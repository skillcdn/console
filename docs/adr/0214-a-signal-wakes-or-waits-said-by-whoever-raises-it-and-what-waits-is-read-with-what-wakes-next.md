# ADR-0214: A signal wakes or waits, said by whoever raises it, and what waits is read with what wakes next

- Status: Accepted; how a signal that waits joins a turn and what a restart does with it (point 6), and the page's word (point 7), are amended by [ADR-0228](0228-a-signal-that-waits-joins-a-turn-only-during-the-agents-own-tool-call-and-a-bare-restart-begins-no-session-for-it.md): it joins only during a tool call of the agent's own, and a bare restart begins no session for it; its consequence that an account which follows a task reads its news with its next wake is amended by [ADR-0234](0234-the-end-of-the-work-on-a-task-wakes-whoever-follows-it-on-purpose.md): the end of the work on a task it follows on purpose wakes it; [ADR-0299](0299-whose-run-the-console-ended-for-silence-is-told-once-in-news-that-begins-no-turn.md) adds a case to point 3: `ready` waits where it says that the console ended the member's own run
- Date: 2026-12-06
- Follows [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md), point 3: a turn begins for what asks something of the account. Adds to [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), points 4 and 10, and to [ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md): what an agent account is told is still a signal on its record, and not every signal begins a turn. Rests on [ADR-0131](0131-a-signal-is-delivered-when-the-product-took-it-and-an-event-says-which-sub-agent-made-it.md), whose one mark of what is delivered stays. The contract is in [specs/runner.md](../specs/runner.md#signals).

## Context

Every signal began a turn. A turn of an agent account reads its whole conversation again, so what a turn costs is the conversation, whatever the signal says: a line of news costs what a task does. And much of what accounts at work on one board are sent is news. A task of theirs moved. The account under them runs again. A supervisor wrote that something went out. Each began a turn that read everything and answered that it had read it, and some of those answers woke someone else. Of the turns counted for ADR-0213 that another account raised, more than half asked nothing of the account that took them.

The board cannot leave the news out: nobody attends an agent account, and what it is not told it does not learn (ADR-0157). What it can do is say which of what it sends asks something of the account now.

## Decision

1. **A signal wakes or waits.** One that waits (`waits`) begins no turn and no session. It is handed to the agent with the next signal that wakes, in the same message, in the record's order; one that arrives while a turn is under way joins it as any other does. Whatever wakes carries what waited: a wake of the board's, the day's briefing, a wake the account kept for itself, a supervisor's word, an interruption.
2. **Whoever raises a signal says so**, and the console keeps it with the signal: `agent_signals.waits`, false where nothing is said. A signal says it as `"waits": true`, and one that wakes says nothing, as before. Only a `wake` and a `tell` may wait: every other kind changes what the account does.
3. **What the board tells waits by what it is** (`notificationWaits`, beside the kinds). It wakes for what asks something: work to begin (`ready`), a comment, a decision that waits, the answer to one the account raised, and how an account under it stands (`agent`). It waits for news of a task, `moved`, `changed` and `archived`; for a task given (`assigned`) that is not also the account's to begin now; and for what an account under it gets over by itself, that it runs again or stopped at its product's limit, which its runner waits out ([ADR-0150](0150-a-runner-waits-out-its-products-usage-limit-and-tells-its-agent-before-it.md)). The notification is made as before, and a person's is the same whichever: nothing wakes a person.
4. **A supervisor says it of a tell**: `console agent tell <handle> "<words>" --waits`, `"waits": true` beside the words. It is for a word that changes nothing of what the account does now. Said of another kind it is refused (`request.invalid`), and the command takes the flag for no other.
5. **A runner says it of a wake its own source raised**: `"waits": true` on `POST /api/v1/agents/me/signals`. A console of before reads that body by a schema that drops what it does not name, records a wake that wakes and sends it back so: a runner sends the word to whatever console it runs against, and asks no version.
6. **What a runner does with it.** It is the runner's alone to know whether a turn is under way, so the holding is the runner's.
   - With no turn under way, a signal that waits is held: not handed over, and no session begun for it.
   - The first message that begins a turn after it carries everything held, the oldest first, within the bounds a message has (twenty signals, 16,000 characters, the rest named by their count).
   - With a turn under way it is handed over as any signal is, where the product takes a message within a turn. Where it takes one only when the turn is over, it is held until something that wakes goes with it: nothing that waits begins a turn.
   - `delivered` is one number still. A signal held is not delivered, and none after it is counted before it, one the runner acted on itself among them. A runner started again is sent what was not delivered, with the word, and holds it again.
   - A runner of before reads no such word and wakes for every signal, as it did.
7. **It is shown where the record is.** `console agent signals` marks a signal that waits, `wake (waits)`. On the account's page a supervisor's word that waits for an agent at rest says that it is read with whatever wakes the agent next, where another says that it is on its way.

## Consequences

- **An account is woken by what asks something of it.** As the kinds stand where an account chose nothing, a manager that is an agent account is woken when an account under it stops, is refused, fails or falls silent, and not when it runs again or meets its limit. An account that turned on the news of its tasks, or follows one, reads it with its next wake.
- **What waits is read late, and how late is not bounded.** An account that is briefed reads it with the day's briefing at the latest; one that nothing wakes reads it when something does. What must not wait is said with a tell that wakes or with a comment.
- **Nothing rests on the word but what a turn costs.** A runner of before wakes for everything; a console of before records every wake a runner raises as one that wakes. Either reads the other.
- **The record shows a signal that waits as not delivered until it is read**, and what came after it too, a `set` or a `stop` the runner acted on among it. A runner started meanwhile acts on those again, which changes nothing: each says how things stand from then on.
- **The page's composer sends no word that waits.** The command does; a way to say it there is a decision of design.
- **Rejected:**
  - a kind of its own for what waits: a runner reads the kinds as a closed list, and one of before would refuse the signal whole, where it reads past a field;
  - holding it back at the console until something wakes: the console does not know whether a turn is under way, and what waits would no longer join one;
  - a second mark for what was delivered out of order: every message that begins a turn carries all that waited, so nothing is ever delivered ahead of it;
  - a choice by account of what waits: a kind turned off is how a member hears nothing of it, and whether news begins a turn is what the news is, and no taste;
  - telling an agent account no news at all: what it is not told, it does not learn.
