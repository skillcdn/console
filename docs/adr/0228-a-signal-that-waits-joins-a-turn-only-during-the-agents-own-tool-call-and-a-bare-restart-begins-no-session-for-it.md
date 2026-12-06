# ADR-0228: A signal that waits joins a turn only during the agent's own tool call, and a bare restart begins no session for it

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md), points 6 and 7, and [ADR-0204](0204-a-runner-wakes-an-agent-at-rest-once-for-a-newer-command.md), point 2, in what keeps an agent from being at rest.

## Context

The review before the release of ADR-0214 found three ways a signal that waits still began a turn. Handed into a turn under way "as any signal is", it could arrive as the turn was ending, and a product that starts a turn for a message it takes late began one for it. A runner started again with nothing new, or reset, began a session to hand over what it held. And the account's page said "on its way" of a word for an agent at work under a product that takes no message within a turn, where it waited for the next wake.

## Decision

1. **Into a turn under way, a signal that waits is handed only while a tool call of the agent's own is under way.** Otherwise it is held until the next tool call of that turn, or until the next signal that wakes. A turn whose last step is the agent's answer takes nothing more that waits.
2. **A runner started again, or reset, begins no session for what it holds.** What waited is read with the next signal that wakes, as any held signal is.
3. **The page's word follows the product:** a supervisor's word that waits for an agent at work under a product that takes no message within a turn says that it is read with whatever wakes the agent next, as for an agent at rest.
4. **What keeps an agent from rest is what wakes,** not what waits: ADR-0204's "nothing waits to be handed to it" reads "nothing that wakes waits to be handed to it", as ADR-0214 had it in practice.

## Consequences

- A word that waits never costs a turn of its own, on any product.
- A product's own web search, written as a tool call with no answer, can still let a word that waits into a turn the agent ends right after it, with no thinking between: the word is read in that turn, and begins none.
- **Rejected:** a bound of its own on how many held signals are kept: they are kept in memory and in the record, and the message that carries them is bounded as every message is.
