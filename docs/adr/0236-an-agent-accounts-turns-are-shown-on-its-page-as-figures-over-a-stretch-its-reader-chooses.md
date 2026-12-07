# ADR-0236: An agent account's turns are shown on its page as figures, over a stretch its reader chooses

- Status: Accepted; what began a turn (point 4) is amended by [ADR-0237](0237-a-turn-an-agent-accounts-runner-began-with-a-word-of-its-own-is-said-as-the-runners.md): its runner, where a word of the runner's own began it
- Date: 2026-12-07
- Amends [ADR-0233](0233-the-console-reads-what-an-agent-accounts-turns-cost-from-its-transcript-and-shows-the-size-of-its-conversation.md), its consequence that the page shows none of it.

## Context

[ADR-0233](0233-the-console-reads-what-an-agent-accounts-turns-cost-from-its-transcript-and-shows-the-size-of-its-conversation.md) made the console read where an agent account's turns went and how large its conversation is, and said it from the command alone: `console agent turns`, a line a turn under each day, with the day's sums. The account's page, where its supervisors watch it, said nothing of it, and a person who supervises an account reads a page and not a command. What the page and the command say of one thing is the same, so that a person and an agent who supervise the same account talk about the same figures.

## Decision

1. **A view of its own on the account's page, Turns**, beside its sessions (`/agents/<handle>/turns`): for whoever the page shows its sessions to, its supervisors. It reads what the command reads, `GET /api/v1/agents/<handle>/turns`, and nothing new is answered for it; nothing a turn said, thought or was told is shown.
2. **Over a stretch its reader chooses**: the last 24 hours by the hour, or the last 7 or 30 days by the day, 7 days first, the 30 days offered to an administrator alone, who reads that far back, each from the start of an hour or a day on the reader's clock. The page reads the console's pages of turns one after the other from the stretch's start, newest first, 2,000 turns at most; past them, the figures are of the latest and say so. Where the console answers its reader from later than the stretch's start all the same ([ADR-0230](0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md)), the figures begin where the console read from, and say what is older is an administrator's.
3. **Figures first, then what they come from.** How many turns, how many called no tool with their share, the tokens read where the product counted them, of how many turns where not of all, and the conversation as it stands, each with its run; the turns step by step as stacked columns, those that called none on those that called one, and beside them what began them, as one whole in its parts with what the turns each began came to, so that where turns that asked nothing come from is read at once; the conversation's size at the start of each turn, a line that falls where the product compacted it or a new conversation began; and the turns under their days, a row each, the days' tables sharing their columns and the first showing their heads, the latest fifty first and more on asking: when it began and what began it, how it ended where it did not complete, how long it ran, its tools and its sub-agents', the conversation's size at its start and the tokens it read, with the day's sums at its foot, the day's line of the command at its head.
4. **What began a turn** is where the first signal it was handed that did not wait came from, the first of any where all waited ([ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)), and the product by itself where it was handed none: the board, a person, the messenger, the schedule, the console, or a source the page does not know.
5. **Built from the console's parts.** The figures, the charts, the share and the tables are the charts' parts ([ADR-0123](0123-charts-are-parts-placed-by-measures-and-drawn-by-the-stylesheet.md)), the stretch a choice of the toggle's chips; the page's file places them. No part is added; two gain a way each, for any page: the chart stacks its columns, for the parts of one count, and a table says its columns' heads without showing them, where a table above it shows them.

## Consequences

- **A person reads an account's turns where they watch it**, and reads the same as the command: a day's head on the page is the day's line of `console agent turns`.
- **A stretch costs a read a page of 200 turns.** A week of an account at work is one or two, a month of a busy one ten at most; what the stretch comes to is summed in the page from the turns read, as the command sums a day.
- **The account itself** reads its own turns from the command, as before; the page shows them to whoever supervises it.
- **Rejected:**
  - Sums answered by the console for a stretch. The page reads the turns to list them anyway, and the command sums what it reads; a second read of the same transcript would say a part of it again. Taken up where a stretch's 2,000 turns are met.
  - The turns under the sessions' view. A conversation, and the turns in it, runs through several sessions, and a stretch through several conversations: the sessions' list is by session, the turns by time.
