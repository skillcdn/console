# ADR-0222: A take ends no run unasked: a run of the same sign-in goes on, and another is ended by `--over`

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0020](0020-the-console-does-not-claim-an-agent-is-at-work-a-run-says-when-it-was-last-heard-from-and-a-new-run-takes-over.md), point 2, in what a take does to the run open on a task, and [ADR-0217](0217-a-run-is-worked-from-what-a-take-prints-and-a-turns-last-words-are-said-to-reach-nobody.md) in its consequence that `console whoami` says a take ends it.

## Context

ADR-0020 had a run begun on a task take over the one open on it, and left it to an agent sent to a task to read the runs on it first, as the skill said. Since ADR-0217 nothing is read before a take: the take prints the task. So the run a take ended was found only after it was ended: the run an earlier session of the same sign-in left waiting on a decision, another agent of the same person's, or another member's agent at work. `whoami` said that a take ends a run open on the task, in a line a fresh context reads once.

## Decision

1. **A run this sign-in began goes on.** A take of a task with such a run open begins no run, and prints what a take prints with that run, its first line saying that it goes on and naming the decision it waits for, where it waits for one. A new conversation told a task's number carries on where the last one stopped.
2. **A run begun otherwise refuses the take,** `run.open`, exit `1`: whose it is, since when, and the whole line that takes the task all the same.
3. **`console take <number> --over` takes it as a take did before:** the run open on it ends as taken over (`run.taken_over`), and the new run begins. The console's route is unchanged: a run created through the REST API still takes over the one open, as ADR-0020 says; the command asks before it creates one.
4. **`whoami` says nothing of it.** The refusal says it where it happens.

## Consequences

- An agent no longer ends another's work by being told a number: it is stopped with whose run it is, and its person decides.
- One more refusal to read, once, where two agents meet on one task; a sign-in that left its own run open meets none.
- A command of before still ends the run open on a task when it takes it; the change is the command's, and its changeset says `Breaking:`.
- **Rejected:**
  - refusing every take of a task with a run open, the same sign-in's too: a conversation that lost its context would have to find its own run's id before going on;
  - the refusal in the console's route: a run created by other means than the command (a plugin, a script) has its own reasons, and ADR-0020's takeover is how a stale run gives way.
