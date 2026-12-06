# ADR-0216: What is said to an agent account at a messenger wakes it, and what else is written where it is a member is handed to it gathered, at an interval

- Status: Accepted; points 9 and 10 are amended by [ADR-0224](0224-the-rows-of-conversations-heard-whole-are-taken-away-and-what-stops-the-gathering-is-said-to-the-account-once.md): the rows of conversations heard whole are taken away by a migration, and what stops the gathering is said to the account once
- Date: 2026-12-07
- Supersedes [ADR-0201](0201-of-the-wakes-a-runner-raises-within-an-hour-those-raised-by-listening-alone-are-held-to-a-share-the-runner-counts.md) and [ADR-0203](0203-what-a-runner-let-go-of-by-listening-alone-is-said-to-the-agent-with-the-sources-next-wake.md): no wake is raised by listening alone any more, so there is no share to hold such wakes to and nothing let go to tell of. Amends [ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md), points 1, 2, 5 and 7: an account's word of a conversation leaves it out, and no longer hears it whole, and a runner moves no `channels` to the record. Amends [ADR-0191](0191-a-wake-at-the-messenger-follows-the-messengers-own-rules-of-notification-whoever-wrote-and-the-source-keeps-the-threads-an-account-follows.md), points 1 and 7: a channel is heard whole by nothing, a call of a group of members wakes, a reply in a followed thread that names others waits, and the wake of a joining says what is gathered. Follows [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md) and uses [ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md). The contract is in [specs/runner.md](../specs/runner.md#wake-sources).

## Context

An agent account had two ways to stand to a channel, and both were wrong.

It could listen to it whole (ADR-0190). Every message there then began a turn, and a turn reads the account's whole conversation again, whatever the message says (ADR-0213). Most of what is written in a channel is said to nobody by name: a report an app posts, two people settling something between them. ADR-0201 held those wakes to a share of the hour, four hundred, and ADR-0203 told the account how many were let go. That bounded the worst hour and left the rule as it was, a turn for a message that asked nothing.

Or it could not listen. Then it was woken by what names it and learned nothing else of the channel. What its team decided there an hour ago it did not know, unless a later wake happened to carry it as what was said before.

A person in a channel does neither. They are told at once of what is said to them, and they read the rest when they next look.

## Decision

1. **What is said to the account wakes it**, as before and by the messenger's own rules (ADR-0191): a direct message; a message of a group conversation it is in; a mention; a call of everyone; a call of a group of members, which the account may be in and nothing in a message says; a reply in a thread it follows. Where an event does not say which member it was delivered for, a message a person wrote that names a member wakes too: it may name the account. A reply in a followed thread that names other members and not the account is theirs first: its wake waits (ADR-0214).

2. **No conversation is heard whole.** No word of the account's and no key of a desk makes every message of a channel a wake. `MAX_LISTENED_WAKES_PER_HOUR`, `WakeHost.room`, the moments the runner kept of such wakes, and the lines that told of what was let go (`letGoParts`, `LetGo`) are removed with the rule they served. The console's own bound of the wakes a runner raises within an hour (ADR-0132) stays.

3. **What else is written where the account is a member is gathered.** A message in a conversation itself, outside any thread or sent to the conversation too, that wakes nobody by point 1 is noted by its conversation, and no more: nothing is read for it. A reply in a thread the account does not follow is not gathered. The message its thread began with says how many replies stand under it.

4. **It is handed over at an interval, in one wake.** Sixty minutes where the desk says nothing; `gather.every` in `runner.json` names another, in minutes, fifteen at the least and a day at the most. The interval is counted from one hand-over to the next whether or not anything was handed over, so a message waits between nothing and the interval, and is never a wake of its own.
   - **Why sixty.** What is gathered asks nothing now, by what it is: whoever wants the account sooner names it, which wakes it at once. Within a working day an hour still brings the account what its channels said several times over, and each time costs one turn at the most, where hearing whole cost up to four hundred an hour. The floor of fifteen keeps a desk from turning the interval back into a wake a message.

5. **What the wake carries**, conversation by conversation, the ones a person wrote in first:
   - a line of the source's own: which conversation, how many messages were written there, whether that counts from the last message a wake brought the account from there, and the command that reads it (`console agent messages <source>:<conversation>`);
   - the last three messages, a person's rather than an app's where not all fit, each behind a line that says who wrote it, with their standing where the console says it (ADR-0164), how long ago, under which moment, and how many replies stand under it; four hundred characters of each.

   One wake reads twelve conversations, those written in first, and names the rest by their ids. All of it stays within the text a signal carries: a conversation whose messages do not fit is said in its one line. The account's own messages are no news to it and are left out.

6. **It wakes where a person wrote any of it, and waits where all of it came through an app** (ADR-0214). Agent accounts write through an app, so accounts that talk in one channel do not wake each other by the hour: what they wrote is read with whatever wakes the account next.

7. **Nothing is said twice.** A gathered wake moves the mark a wake of a message keeps for a conversation (`brought`, ADR-0166) to the latest message it read, so the next wake there carries only what was said since. And it reads a conversation from that mark, and leaves out every message a wake carried, so what a wake of a message brought is not gathered again.

8. **A restart loses nothing that was noted.** The note is a name the source keeps with its other marks (`fresh:<conversation>`, with `gathered` for the last hand-over), in the file a source's marks already live in. That is the simpler of the two ways considered: the other, reading every conversation the member is in when a runner starts, needs a list of them and a request each. What was written while no runner listened is not noted. It is brought with the next message there, since a conversation is read from its mark; a conversation nobody writes in again is not read.

9. **Where the account listens** (`console agent listen`, ADR-0190) now says two things: a thread it follows or lets go, as before, and a conversation it **leaves out** of what is gathered (`--off`). Said without `--off`, a conversation is put back, and an account that asks to hear one whole is answered with what is so now. The rows there were carry it, with no migration: a conversation's row with `off` set is one left out. A row kept from before, of a conversation heard whole, says nothing any more, is listed as such, and is taken away when the conversation is said again. Fifty conversations may be left out. A runner moves no `channels` of an old `runner.json` to the record, and the console takes nothing sent as `moved`. The account's page, which shows the list ([ADR-0209](0209-an-agent-accounts-page-shows-where-it-listens-read-there-and-changed-by-the-accounts-command-alone.md)), says each row by the same words.

10. **Without the member's token nothing is gathered**, since nothing can be read; the runner says so in a line. A conversation the messenger refuses to that token is named in the wake, with the messenger's word, and noted no more. A read that failed for now is tried at the next interval, and so is a wake the console did not take.

## Consequences

- An account reads every conversation it is in, a channel it was added to an hour ago among them, without asking for it and without a turn a message. `listen` for a channel is now the way to read less, not more.
- An answer to what was gathered may come an hour late. That is the price, and the wake says where an answer goes: the message's thread.
- **Versions apart.** A console of before ADR-0214 keeps no word of a wake that waits: there every gathered wake wakes, at the interval. A console of before the record of where an account listens leaves nothing out. Against a console of before this decision, `listen <conversation> --off` cannot be kept, and the command says so. A runner of before reads a row left out as a conversation not heard whole, which is what it is.
- A desk whose `runner.json` still names `channels` is read as before and listens to none by it.
- Not seen at a messenger: the gathering is tested against invented events and answers. What the messenger returns for a conversation read from a moment on, in a busy channel, was not seen live.
- Rejected: an interval counted from each message (every quiet channel's message would be a wake of its own, an hour late); gathering replies of threads not followed (a busy thread would crowd out the channel, and its first message already says it is answered); a digest written by a model before the account reads it (a second reader of other people's words, and a cost of its own).
