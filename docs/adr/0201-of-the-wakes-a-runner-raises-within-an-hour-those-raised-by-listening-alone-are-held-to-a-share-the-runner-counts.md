# ADR-0201: Of the wakes a runner raises within an hour, those raised by listening alone are held to a share the runner counts, so that what is said to the agent has room

- Status: Superseded by [ADR-0216](0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md): no wake is raised by listening alone any more, so the share, the count and the question of room are removed; before that, point 5 was amended by [ADR-0203](0203-what-a-runner-let-go-of-by-listening-alone-is-said-to-the-agent-with-the-sources-next-wake.md)
- Date: 2026-12-04
- Adds to [ADR-0132](0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md) (the hour's bound on the wakes a runner raises, and what a runner does where it is refused) and to [ADR-0191](0191-a-wake-at-the-messenger-follows-the-messengers-own-rules-of-notification-whoever-wrote-and-the-source-keeps-the-threads-an-account-follows.md) (what wakes an account at the messenger). The contract is in [specs/runner.md](../specs/runner.md#wake-sources).

## Context

The console takes 600 wakes a runner raises itself within an hour, of whatever kind (ADR-0132), and a runner that is refused one lets go of everything its sources raise for a while. Since ADR-0191 an account is woken by every new message of a conversation it listens to, whoever wrote it, an app too. A channel where an app posts by the hundred fills the hour by itself, and for the rest of it what a person says to the agent, a direct message or a mention, is let go with the channel's posts. Only a sentence of a skill kept an account from listening to such a channel.

Why a message wakes, the wake source alone knows: the console is sent a key and a text, and keeps nothing a wake of one kind could be counted by.

## Decision

1. **A source says of a wake whether it is raised by listening alone** (`listened`, of what it raises): by the account's listening to a conversation whole ([ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md)) and by nothing else. For the `slack` source that is what is written in a channel the account listens to, to nobody by name and in no thread it follows. A direct message, a message of a group conversation, a mention, a call of everyone, a reply in a thread the account follows and the word of being added to a channel are said to the agent, and are none.
2. **The runner raises 400 of them within an hour at most** (`MAX_LISTENED_WAKES_PER_HOUR`, the package's), counted by itself over the hour before each, as the console counts, and lets go of one more. So of the 600 the console takes, 200 at the least are always there for what is said to the agent. The console's bound stays as it is, and so does what a runner does where the console refuses a wake.
3. **One that would be let go costs the messenger nothing.** A source asks the runner first whether the hour has room for a wake of its kind (`WakeHost.room`), before it reads the conversation for it or says that it took the message; one raised all the same is let go as it is raised, with the console asked nothing.
4. **The count goes from one runner to the next.** The moments of the wakes it counted are kept with the runner's state, and a runner started within the hour counts on from them. A wake the console did not take is not counted.
5. **The runner says so in a line of its own**, once for as long as it lets them go, and again where none was let go for an hour between. Whether the agent is told of what was let go is left open: it is told nothing, as of what the console refuses.

## Consequences

- **A channel that posts without end costs the account its posts past the four hundredth of an hour, and nothing else**: whoever writes to the agent or names it is heard as before.
- **What is said to the agent can still fill the hour by itself.** Two hundred are kept for it whoever says it, a person, an agent account or an app, which a source does not tell apart for certain. Past six hundred everything is let go for a while, as before.
- **A conversation heard whole is heard for four hundred posts an hour, where it was six hundred**: either is more than an agent works through.
- **Nothing passes between the command and the console that did not before**: it holds with every console the command works with.
- **A runner whose state is gone, or one started on another machine, counts from nothing**, and may raise four hundred more within the hour: the console's bound then holds as before, with everything let go for a while.
- **Not seen at a messenger.** No runner is known to have met the hour's bound there; it is tested against invented events and a console the tests speak for.
- **Rejected:**
  - the console counting each kind: a kind kept with every signal and a migration for a count, which ADR-0132 ruled out, and a console of before would count none;
  - a higher bound: what a wake source that repeats itself costs is what the bound is for;
  - letting go of a channel's posts only once the console refuses: the hour is full by then, and what frees up goes to whichever comes first;
  - a group conversation counted among them: the few who are in one chose the agent among them;
  - a share of each conversation's own: a count for every one of them, where one share answers.
