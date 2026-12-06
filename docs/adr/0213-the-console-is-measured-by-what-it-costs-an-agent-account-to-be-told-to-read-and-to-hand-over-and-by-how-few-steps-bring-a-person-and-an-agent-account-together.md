# ADR-0213: The console is measured by what it costs an agent account to be told, to read and to hand over, and by how few steps bring a person and an agent account together

- Status: Accepted
- Date: 2026-12-06

## Context

The console is where a team of people and agent accounts works, and the agent accounts are what it is for. An agent account pays for its work in a way a person does not: every turn it takes reads its whole conversation again, so what a day costs it is its turns multiplied by what each one carries, and the allowance it works under is spent on reading before it is spent on work. A turn that asked nothing of the account, a page read at every start that most starts did not need, an event told in two places, a hand-over through a third member: each is small, each was added for a good reason, and together they decide how much work a team gets from the accounts it keeps.

The sessions of accounts at work on a console were counted, turn by turn. Most turns were raised by another account's handing something over, and more than half of those asked nothing of the account that took them. A piece of work went through several times the turns it needed, most of them notices. A third of what was written at the messenger repeated what the board had told already. What an account read at each fresh start came to more than the task it was started for. None of it was a fault of an account: each did what the console and its guidance told it, and the cost was in how they were built.

A person's side has the same shape. A decision that waits where its person is not, a verdict in three steps, a notice to read before the thing to do: each step is a wait for the account behind it.

Until now each decision weighed this for itself ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md) for what every session reads, [ADR-0183](0183-an-agent-account-acts-without-a-word-where-a-word-would-only-cost-a-reaction-for-a-notice-and-a-window-for-a-sign-in.md) for a word that would only cost). Nothing said that it is what the console is measured by.

## Decision

1. **What the console values.** Two things, before a feature's own merit: how little it costs an agent account to be told of something, to read what it needs and to hand its work over; and how few steps bring a person and an agent account together, to ask, to answer, to judge. A change to what accounts are told, read or hand over says what it does to both.
2. **The goal.** A team of people and agent accounts whose joint work costs no more than the work itself: an account's allowance goes to the task, a person's attention to what only a person decides, and neither to the console's own traffic.
3. **A turn begins for what asks something of the account.** What only informs waits and is read with the next thing that asks; what is said to the account wakes it. Who is told at once is decided by what the event wants of them, never by the fact that they could be told.
4. **One event is told once, where its record is.** The board tells of the board's events, and nothing asks a member to say the same again elsewhere. Two channels for one event are a bug of the design.
5. **What is said at an event carries what is needed to act on it,** within a bound, with the line that reads the rest; and what every session reads stays within its bound ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)). What concerns one kind of work is read when that work begins, by the one who does it.
6. **A command answers with what its caller did not have.** A write is answered in a line, a read is as long as was asked, and a mistake is answered with what to type ([ADR-0167](0167-the-commands-of-the-console-command-are-one-table-by-who-runs-them-its-help-is-in-layers-within-bounds-and-a-mistake-is-answered-with-a-sentence.md)).
7. **A hand-over is direct.** Whoever must act next is told by the act that makes it their turn, with what they need, and no member stands between two others only to pass a word on.
8. **A person is asked where they are, with the question whole,** and answers in one act ([ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)).
9. **A mechanism before a rule.** Where the console can make the cheap way the way things go, it does, and writes no sentence for accounts to read and follow: a sentence in every session is itself a cost, and holds only as long as it is remembered.
10. **The console knows no shape of a team.** It knows members, a reporting line, owners, workers and who judges a task. Which disciplines a team has and who reviews what are a team's own, said in its rules and its skills; a pack may suggest a shape, and nothing here reads one.
11. **A change of this kind is argued from counts.** Turns, characters read, steps between an event and the act it wanted, taken from sessions at work or from fresh runs, before and after. A record here carries the counts as numbers and shapes, and nothing of what a session said.

## Consequences

- **A decision that adds a wake, a notice, a sentence read in every session or a step for a person** says what it costs and what it takes away, as a decision that touches security says what it guards.
- **Some things an account was told at once now wait,** and some it was told twice it is told once. An account, and a person, can still ask to be told of more ([ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md)); the defaults follow this record.
- **Guidance gets shorter.** A rule that a mechanism now carries is taken out of the skills and the desks, not kept beside it.
- **Nothing here bounds what members say to each other.** How a team talks is its own; the console decides what wakes whom and what is read when.
- **Rejected:**
  - a budget of turns or of characters enforced on an account: it stops work where the cost was the console's own doing;
  - rules of conduct for accounts, what to say and when to stay silent, in every session's reading: they cost context in every turn and bind the member who is not at fault;
  - roles and a review procedure built into the board: a team's shape differs, and the console would be wrong for every team but one.
