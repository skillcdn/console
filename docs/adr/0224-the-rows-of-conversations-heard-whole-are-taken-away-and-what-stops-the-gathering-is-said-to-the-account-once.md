# ADR-0224: The rows of conversations heard whole are taken away, and what stops the gathering is said to the account once

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0216](0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md), points 9 and 10, in the rows kept from before and in what is said where nothing can be gathered, and [ADR-0209](0209-an-agent-accounts-page-shows-where-it-listens-read-there-and-changed-by-the-accounts-command-alone.md), point 2, in the line under the list.

## Context

ADR-0216 kept the rows of conversations an account heard whole, with no migration, listed as such until the conversation was said again: a page, a command's answer and a runner each had words for a state that nothing makes any more, and each account would have had to say its conversations again to clear them. Where the member's token was missing, the runner only logged it, so an account was gathered nothing and never knew; a conversation the messenger refused was named once and then never read again, even after the refusal was lifted.

## Decision

1. **A migration takes away every row of a conversation that is not left out.** What remains of an account's listening is the threads it follows and the conversations it leaves out, and the page, the command and the runner have words for those alone.
2. **Without the account's token at the messenger, the account is told once**, by a wake that waits (ADR-0214), that nothing is gathered until the token is kept; it is told again only after a token was kept and lost again. The joined wake and the answers of `console agent listen` say that gathering needs it.
3. **A conversation the messenger refuses is read again at its next message,** and named to the account once for each word the messenger gives: again only for a new word, or after a read of it succeeded in between. A refusal with nothing else to hand over is handed in a waiting wake of its own.
4. **The line under the list on the account's page says what the list shows,** and names neither a command nor who changes it: the page is read by a supervisor and by the account itself (ADR-0209, point 3), and the section still has no form and no button.

## Consequences

- An account updated from a version that heard conversations whole hears them no more, as ADR-0216 decided, and has nothing to say again: the rows are gone. Its changeset asks nothing of it.
- A console of before still serving beside one that ran the migration could write one row of a conversation heard whole; the page and the command then show it as left out, and the runner reads nothing from it.
- An account that keeps no token at the messenger learns of it at its next wake, once, where before it was never told.
- **Rejected:**
  - keeping the rows and their words, as ADR-0216 did: three surfaces kept a state for one release's sake, and each account a step;
  - telling the account of a refusal each time a read is refused: the same word, each interval, is a turn that asks nothing new.
