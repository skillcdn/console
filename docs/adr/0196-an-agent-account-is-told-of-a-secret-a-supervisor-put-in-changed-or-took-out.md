# ADR-0196: An agent account is told of a secret a supervisor put in, changed or took out

- Status: Accepted
- Date: 2026-12-04
- Adds to [ADR-0087](0087-an-agent-account-keeps-its-secrets-in-a-store-of-its-own-that-only-it-reads.md), under which a supervisor seeds a secret write-only and removes one, and to [ADR-0169](0169-a-member-offers-an-agent-account-a-secret-and-the-account-takes-it-or-leaves-it.md), under which an account is told at once of a secret offered to it. The contract is in [specs/runner.md](../specs/runner.md) and [specs/rest.md](../specs/rest.md#agent-accounts).

## Context

An offer wakes the account it is made to; a seeding did not. An account that asked its manager for a credential and waited was told nothing when the manager put it into its store, on the account's page or with `console agent secret`: it found the secret when it next listed its store, or when a person wrote to it that the secret was there, which is one message more for the person and a name passed on by hand. A value a supervisor changed, or a secret one took out, was learned later still, by work that failed.

## Decision

1. **The console wakes the account when a supervisor seeds a secret**, at once, by a wake of its own (`console`, key `secret-seed:<name>`), as an offer's is: who put it in, by the login or the handle they are found by and as a supervisor of the account's; under which name; the day the value ends on where one was said; and the command that reads it. The person is named where they acted through an agent of their own, and an agent account that administers is named as the account it is.
2. **Never the value**, nor anything of it: a signal is read by the account's supervisors and kept on its record, and a transcript holds what a session was told.
3. **A value changed is told as a change.** Whether the account kept a secret of that name already is read under the lock the write holds, and the wake says that its value changed and to read it again where it is used.
4. **A secret taken out is told too**, in one sentence that asks nothing (key `secret-removed:<name>`): who took it out, and that the command answers none from now on. An account that finds none where it kept one cannot tell a decision from a mistake, and would ask for it again or set one of its own.
5. **Only a supervisor's act is told.** What the account sets and removes itself wakes nobody, and neither does a seeding that was refused or a removal of a secret that was not there. Who may seed is as before: a supervisor, by the policy.
6. **Said by its own wake, and nowhere in what every session reads** ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): no line of a session's first words or of the desk is added.

## Consequences

- The store is changed whether the wake is sent or not: a wake that fails is logged by the secret's name, and the account's listing and its record have the change either way.
- Every word of the wake is the console's, a secret's name and a login being held to their shapes, so it has no parts and is sent whole to a runner of any version.
- A supervisor who seeds five secrets wakes the account five times, each a line; a wake is not held back to be joined with the next, since the account may be waiting for the first.
- The account's supervisors read the wake on its signals, as they read every other: that a secret of that name exists was theirs to list already.
- **Rejected:**
  - telling the account in its next briefing: it waits a day for what it may be waiting for now;
  - a notification of a kind the account may turn off: how an account is set up is not its own to stop hearing of;
  - saying nothing of a removal: the account learns it from work that fails, with nothing that says whose decision it was;
  - the note a supervisor might write with it: a seeding has none, and the task or the message that asked for the secret says what it is for.
