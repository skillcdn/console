# ADR-0200: A sending the messenger did not answer is said as not known, and a check reads the threads answered since

- Status: Accepted
- Date: 2026-12-04
- Amends [ADR-0192](0192-an-answer-at-the-messenger-is-sent-by-a-command-that-checks-at-the-moment-of-sending-and-sends-nothing-where-another-wrote-since.md) in two things: what the command says of a sending the messenger gave no answer to, and which replies a check of a conversation reads (its point 2).

## Context

ADR-0192 has `console agent say` send an agent account's words and check, at the moment of sending, that nobody else wrote there since the message the agent read last. A read of the code before the release found two places where it did not hold what it promised.

**A sending without an answer was said as a sending that did not happen.** The source asked the messenger to send and then read its answer. Where no answer came, the connection ended or the time ran out, or the answer could not be read, the command printed `Nothing was sent`. The messenger may have taken the message all the same: what did not arrive is the answer, not the request. An agent that reads `Nothing was sent` sends again, and the conversation holds the same words twice.

**A retry in a conversation passed over the thread it was held back by.** Where others wrote since, the command prints what they wrote and the line that sends after it, with the moment of the latest message read. In a conversation that moment may be a reply's, under a message that began a thread. The next check read the conversation's latest fifty and the replies under the message of that moment, where it began a thread: a reply began none and is not among a conversation's own messages, so whatever was answered in that thread next was not read, and the words were sent over it.

## Decision

1. **Only the messenger's own refusal is a sending that did not happen.** Where the messenger answers `ok: false`, nothing was sent, and the command says so with the messenger's word, as before. Where it was asked to send and gave no answer, an answer that cannot be read, or `ok` with no message named, the outcome is not known: the source answers `unknown` beside the reason, and the command says `It is not known whether it was sent`, that the words may stand there, and the whole line that reads the place, `console agent messages <key>`, with `--after <moment>` where `--seen` was given. It ends with 1 and sends nothing again by itself.

2. **A check of a conversation reads the replies under its messages answered since.** Of the latest fifty, the messages that began a thread are read by their replies after the moment where they are the message of that moment, as before, or where their latest reply, which the messenger names on the message, is after it: the three latest of them. A thread is checked by its own replies, as before.

## Consequences

- An agent that reads the not-known outcome reads the place before it sends again, and sends once.
- A check of a conversation costs up to three reads more, where so many of its threads were answered since. That is within the messenger's limits for one answer.
- A thread answered since under a message older than the latest fifty, or a fourth such thread, is still not read: what was written in the conversation itself holds the answer back all the same, as ADR-0192 says of the fifty.
- **Rejected:**
  - sending again where no answer came: the messenger has no word by which a second request is known as the first;
  - reading the place after an unanswered sending to say which it was: the read may fail for the same reason, and a message that arrives a moment later is missed; the agent reads the place when it is next at it.
