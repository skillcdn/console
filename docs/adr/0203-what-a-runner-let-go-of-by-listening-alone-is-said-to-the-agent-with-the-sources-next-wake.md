# ADR-0203: What a runner let go of by listening alone is said to the agent with the source's next wake, by how many of which conversation

- Status: Superseded by [ADR-0216](0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md): nothing is let go by listening alone any more, and what is written where an account is a member is handed to it gathered
- Date: 2026-12-06
- Adds to [ADR-0201](0201-of-the-wakes-a-runner-raises-within-an-hour-those-raised-by-listening-alone-are-held-to-a-share-the-runner-counts.md), whose point 5 left open whether the agent is told of what was let go. The contract is in [specs/runner.md](../specs/runner.md#wake-sources).

## Context

Since ADR-0201 a runner raises 400 wakes within an hour for what is written in the conversations its account hears whole, and lets go of every one past them. It says so in a line of its own log, and the agent is told nothing: it takes a channel it listens to for quiet while an app posts there by the hundred, and what it listened for went by unread. Whether to read what was written or to hear the channel whole no more is the agent's to choose ([ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md)), and it cannot choose what it is not told.

The runner alone knows what it let go: the console is asked nothing for such a wake. What it knows of one is its kind; where it was written, the source knows.

## Decision

1. **A source says where a wake raised by listening alone was written** (`place`, beside `listened`): the conversation, as the source spells one after its own name in a key. The `slack` source says the channel.
2. **The runner counts what it lets go of them, by source and by conversation**: one it had no room for when the source asked first (`WakeHost.room`), and one let go as it was raised, each once; past the share of ADR-0201, and while the console takes no wake of the runner's at all ([ADR-0132](0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md)). Twenty conversations of a source are counted apart and the rest together, with whatever the source does not itself spell as a conversation. It keeps a number for an id, and never a word of a message.
3. **The source's next wake says it**, whatever that wake is, in a few lines of the wake's own after what the source said: how many messages of which conversation did not wake the agent, and how far back that goes; that an hour brings so many of what is written where it listens to every message; the command that reads what was written there (`console agent messages <source>:<conversation>`), where the source reads one; and the command that takes the conversation off (`console agent listen <source>:<conversation> --off`), where the source takes the account's word of where it listens. The three conversations with the most are named and the rest summed; the commands name the first.
4. **Once an hour for a source at the most.** The first wake after one was let go says so, and no wake says it again within the hour: the next after that says what was let go since. What a wake said is taken off the count once the console took the wake. A wake that has no room for the lines whole goes as it is, and the next carries them.

## Consequences

- **An agent learns of a flood with the wake after it began**, and has both ways out in front of it. The line of the runner's log stays as it is, for whoever reads the machine.
- **Nothing passes between the command and the console that did not before**: the lines are part of a wake's text, written as a source's own lines are, and a console of any version takes them.
- **The lines are the runner's and read as a source's own**, under the session's mark. They carry a count and an id the source itself spells as a conversation, so nothing a message says reaches them.
- **A source that raises nothing more says nothing.** An account that is said nothing at the messenger, in a channel that went quiet after the flood, hears of what was let go with the next message there, however much later, and is then told how far back it goes.
- **A runner that ends forgets what it counted**, an update's restart among it: what was let go before it is in its log alone.
- **What is said to the agent and let go while the console takes none of the runner's wakes is still said nowhere**, as ADR-0132 left it: the two hundred an hour kept for it are the answer to that, and a wake's kind does not say where such a message would be read.
- **Not seen at a messenger.** No runner is known to have met the hour's bound there; it is tested against invented events and a console the tests speak for.
- **Rejected:**
  - a wake of its own for it: the console takes a wake of a messenger's from a runner and no other kind, and in an hour that is full one more wake is what is let go;
  - telling the agent's supervisors: where an account listens is its own to say, and a kind of notification for it is a change to the console for what a line answers;
  - saying it with every wake: a channel that posts without end would say it four hundred times an hour;
  - the count kept with the runner's state: a file written for every post of a flood;
  - every conversation named, each with its commands: lines without a bound in a wake that carries a message; three and a sum say where to look.
