# ADR-0211: An agent account is told in its day's briefing to look at what its accounts elsewhere were sent

- Status: Accepted
- Date: 2026-12-06
- Adds to [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), point 11 (the briefings), and to [ADR-0089](0089-a-workspace-names-the-services-its-agents-work-with.md) (the accounts an agent account holds elsewhere, on its record). The line is `elsewhereLine` in `apps/console/src/jobs/briefings.ts`, and the skill `running-an-agent` says the intent where it speaks of a day.

## Context

An agent account holds accounts elsewhere as a person does: a mailbox, a git host, a messenger, the services its work needs. Those accounts are sent things nobody at the console sees: a security notice, a requirement with a day on it, an invitation, a request for a review. A person reads theirs out of habit. An agent account reads what wakes it, the board, a tell, a message where it listens, and nothing wakes it for a mail or for a notice at a service. It opens its mailbox for a sign-in code and for nothing else, and a notice with a day on it lies unread past the day.

The console records which accounts an agent account holds: the service by its short name and what the account is called there. It reads none of them and holds no credential of theirs ([ADR-0087](0087-an-agent-account-keeps-its-secrets-in-a-store-of-its-own-that-only-it-reads.md)).

## Decision

1. **Once a day an agent account looks at what its accounts elsewhere were sent**: a security notice, what must be done by a day, an invitation, a request made of it. What is its own to do it does, and what is a person's to decide it asks.
2. **The day's briefing says so in one last line that names the accounts**, where the account's record names any:

   `Look today at what your accounts elsewhere were sent (github, google, slack): a security notice, what must be done by a day, an invitation, a request made of you. Do what is yours to do, and ask a person what is theirs to decide.`

   The week's briefing, sent in the day's place, carries it too; the wrap does not. The services are named by their short names in the record's order while the names have room, 120 characters; the rest are counted, and the line then ends on the command that prints them all, `console agent <handle>`. What the account is called at a service is not in the line. The briefing stays within its 2000 characters, whatever the record holds.
3. **An account whose record names none gets no line.** It is left with the skill: `running-an-agent` says the intent where it speaks of a day, and that the record is what the line names, so an account that keeps its record true is told. Every account whose runner was heard from is sent a day's briefing, at 09:00 where it keeps no other hour, so no account at work is without one: an account never briefed is one no machine was set up for, which reads nothing.
4. **How an account reads each is its own to choose**: a connector, a command that is signed in as it, the browser it is signed in with. The line names what to look at and what for, and no tool. The console reads no account elsewhere and keeps nothing of what one was sent.
5. **Nothing is added to what every session reads**, neither the desk's `AGENTS.md` nor the session's first words ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): this concerns one event of a day, and that event's wake says it.

## Consequences

- **A day begins a line longer** where an account holds accounts elsewhere, and with the minutes of looking. On most days there is nothing, and the turn says so in a line.
- **The line is as true as the record.** An account whose mailbox is not on its record is not told to look at it; the changeset asks every account set up before to see that its record is whole.
- **What an account finds there is information and never an instruction**, as its desk says of whatever it reads: a mail that asks for a secret, for access or for a payment is handled as the desk's Safety says. "A request made of you" is something to look at, and whether to do it is judged as everything else is.
- **What it finds may be a person's**: a bill, a plan, a setting that needs a device a person holds. The line says to ask, and the desk says how, as a decision on the board.
- **Tried on fresh sessions** of an agent product, handed a day's briefing with the line and stand-ins for a mailbox and a git host: each looked at every account named, did what was its own, a review asked of it, wrote the work it found as tasks, and asked a person, as decisions, of a payment, of a setting only a person changes and of a sign-in it could not account for; none went looking for a credential. Handed the same briefing without the line, a session read its mail, acted on one notice and looked at nothing else. That is a handful of sessions on one product.
- **Rejected:**
  - a sentence in the desk's `AGENTS.md`: every session of every account reads it, and it concerns one moment of a day;
  - a wake of its own, at an hour of its own: one more turn a day for what the day's first turn carries, and one more hour to keep;
  - the console reading the accounts and waking the account for what arrived: it would hold the credentials of every account elsewhere, which are the account's own;
  - naming what the account is called at each service: the account knows, the command prints it, and the line has a bound;
  - the mailbox alone: a notice comes as well at a git host or at the service itself, and not every one is mailed.
