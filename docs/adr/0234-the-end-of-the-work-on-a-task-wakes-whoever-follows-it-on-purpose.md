# ADR-0234: The end of the work on a task wakes whoever follows it on purpose

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md), its consequence that an account which follows a task reads its news with its next wake. Follows [ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md), point 3, and [ADR-0215](0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md).

## Context

A member turns on a task their settings would tell them nothing of with `console task follow`, and is then told of everything on it (ADR-0157, point 3): it is the member saying so of that one task. Under ADR-0214 what such a member is told of a move waits: a move is news, and a turn reads the account's whole conversation again.

An account asked to say when another account's work is over follows that task. When the run ends and puts the task up for review, the account is told so as news, and the signal waits behind whatever wakes it next: the person who asked learns of the end only by asking again. Meanwhile any comment on the same task would have woken the account at once, since a comment asks to be read.

The end of the work is what a member follows a task for. ADR-0214 holds that a turn begins for what asks something of the account; for a member who followed a task on purpose, its end asks.

## Decision

1. **The end of the work on a task wakes an agent account that follows it on purpose.** The task went up for review, was done or was dropped, and is there still when the board reads it. An account follows a task on purpose where it turned the task on and is told of the move for that alone: it is not the task's owner, worker or reviewer under a kind it has on.
2. **The wake carries what the end came with**, as the judge's and the workers' do (ADR-0215, [ADR-0166](0166-a-wake-carries-what-the-agents-conversation-does-not-hold-and-says-it-once.md)). A run that put the task up for review carries the words it ended with; a verdict carries its words. A runner that does not read a wake in parts is told the line as before.
3. **Everything else a follower is told stays as it is.** A comment wakes it; a change, another move and the task put away wait. A run given up ends nothing: the task waits to be taken again, and its move waits too.
4. **Whoever is a task's of themselves is told as before.** The owner, the workers and the reviewer are woken by ADR-0215's rules and no other, so that a task done does not wake them for nothing.

## Consequences

- A member who follows a task to learn its end learns it when it comes, with what it ended with, and needs no read of the task to learn what came of it.
- A task that goes up for review and then passes wakes its follower twice, once for each end. Both are what it followed the task for, and only an account that turned the task on is woken.
- The console decides it, and a runner of 0.6.6 carries it out as it stands: the signal says whether it waits.
- **Rejected:**
  - A choice in `console task follow` of whether its news wakes. ADR-0214 rejected a choice by account of what waits: whether news begins a turn is what the news is.
  - A wake an account sets for itself on a task's end. Following a task already says that the member wants to know what becomes of it.
  - Waking a follower for every move or change. What is no end gives it nothing to act on.
  - Waking the owner, the workers and the reviewer at every end. A task done made workers' turns that had nothing to do, which ADR-0215 ended.
