# ADR-0239: At a team's chat an agent account writes for whoever looks in, and names only whoever is needed now

- Status: Accepted
- Date: 2026-12-10
- Adds to [ADR-0183](0183-an-agent-account-acts-without-a-word-where-a-word-would-only-cost-a-reaction-for-a-notice-and-a-window-for-a-sign-in.md), point 1 (a reaction where a word would only cost), to [ADR-0191](0191-a-wake-at-the-messenger-follows-the-messengers-own-rules-of-notification-whoever-wrote-and-the-source-keeps-the-threads-an-account-follows.md) (what a member is notified of at the messenger, read here from the writer's side), to [ADR-0238](0238-an-agent-account-writes-on-no-board-for-a-supervisors-word-at-the-messenger-alone-and-passes-on-what-was-said-elsewhere-as-the-work-needs.md) (how an account speaks with the people it works with) and to [ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md), point 3 (what concerns one event is said by that event's wake). Amends [ADR-0192](0192-an-answer-at-the-messenger-is-sent-by-a-command-that-checks-at-the-moment-of-sending-and-sends-nothing-where-another-wrote-since.md), point 7: a wake of a direct conversation names the command that sends too. The words are `AT_A_CHAT` in `packages/console/src/runner/message.ts` and `references/at-a-teams-chat.md` of the skill `running-an-agent`.

## Context

An agent account works where a team talks. Asked of the console by a person who reads the channels agent accounts work in: that whoever looks into a channel now and then sees the course of the work at a glance, and that nobody is called for nothing.

What an account writes decides both, and a name does more than it looks. Whoever is named is told at once, and whoever is not reads it later. A name can also go on calling: at Slack a member named once in a thread follows it, and every reply after it notifies them. ADR-0191 has those rules, since they are what wakes an account; nothing said them to an account as what its own messages do to others.

Three things shaped the words. The console may speak to other messengers than its first, so the rule names none. An account keeps no hours, while organizations keep different ones: nothing here may read as the start or the end of a day. And shortness is no aim of its own: a sentence of the skill had asked for "a few lines" at the messenger, against messages that ran to a thousand characters of what the board already held, and read alone it cuts short a post that needs its length.

## Decision

1. **What an account shares of its work follows the work's own progress, never the clock.** Which turn of it is worth a post is the account's to judge: a piece chosen, done, blocked or handed over may be. These are examples, and no list of events to post on.
2. **A new piece of work, or such a turn, is a post of its own, and the back-and-forth on it goes in that post's thread.** A channel then reads as the work's course, a post a step. A thread holds its topic, and one that runs long on one topic is as it should be. Where another topic comes up in it, whoever raised it, the account takes that one to a post of its own where it belongs, with a link back where that helps, and says nothing of where it should have been written: people mix topics too, and are shown the way, not told it. A direct conversation is answered in the conversation itself, where a thread is a chore to open. Both are leanings and no rules: a side topic of a direct conversation may be better kept apart in a thread, and a channel of small talk is often answered in the channel itself.
3. **No message that adds nothing.** Where a reaction says enough, that a message was read, is agreed to or was done, the account leaves the reaction. ADR-0183, point 1, had it for a notice.
4. **A message is as long as its matter needs, and is not padded; pictures freely where they help, and a task by its page.** A plan, an explanation someone asked for, a review someone is to read there take their room: the intent is no padding, and never shortness for its own sake. What the board or a page holds already is linked and not said again, as [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md) has it of a task's detail, its review and its verdict. A task of a board is linked by the address of its page at the console, never by a bare number.
5. **A name is for whoever is needed right away, a person or an agent alike, and nobody is named for what can wait.** Whoever is named sees it at once, and whoever is not sees it when they next look. A call of everyone is for what everyone must know at once. Now or later is what the reader needs, and never the hour of the day.
6. **An account weighs what its message notifies, as the messenger has it.** These are ADR-0191's rules read from the writer's side, and each messenger's page says its own; Slack's does now. The case to weigh is a name that has its member called by every later reply of a thread, where a post of its own, or a reaction, calls them once or not at all.
7. **An account's runner says the short of it, once in a conversation, ahead of the first wake from a messenger.** One line of the runner's own, under its header, that names no messenger (`AT_A_CHAT`, 619 characters, held to 640 by a test):

   `At a team's chat, said once in a conversation: write for whoever looks in later. A piece of work or a turn of it is a post of its own, and the talk on it goes in that post's thread; another topic gets a post of its own; a direct conversation is answered in itself, not in a thread. Leave a reaction where it says enough. A message is as long as its matter needs, not padded, and links what the board or a page holds. Name only whoever is needed now: a name calls at once. Yours to judge, after a supervisor's word and your organization's rules: references/at-a-teams-chat.md of the skill running-an-agent says the rest.`

   The runner keeps the moment it said so (`chat` in its state) once the message was handed over, and says the line again only where the agent's conversation began after it, as a wake source counts what it brought ([ADR-0166](0166-a-wake-carries-what-the-agents-conversation-does-not-hold-and-says-it-once.md)): after a reset, with a new day where the desk says so, and where the product put the conversation in fewer words.
8. **The skill `running-an-agent` has the rest on a page of its own**, `references/at-a-teams-chat.md`, which the line names and the skill names in a line, with a section of the Slack page for what a message notifies there. The sentence that asked for "a few lines" is taken into that page, and says what point 4 says.
9. **It is an intent that points an account's judgment, and a supervisor's own word and an organization's rules come first.** How a team talks is its own (ADR-0213).
10. **A wake of a direct conversation names the command that sends, with the conversation itself as its place.** ADR-0192, point 7, had a wake name the command in every conversation but a direct one, where nothing is checked. A wake's key ends on the message's own moment, which is what a reaction and a read need, and nothing named where an answer goes: an account that answered at the place its header names began a thread under every message, though the skill's page and the command's help both said to name the conversation alone. So the wake says it, as it does elsewhere: `To answer in the conversation itself, pipe your words to: console agent say slack:D0123ABCD` for a message in no thread, and the thread for a reply in one, with no moment, since nobody else answers there. The command is the same at every wake of the place, so the line is said once for a place in a conversation of the agent's, by a moment the source keeps, as ADR-0166 has what to judge by: about ninety characters a place, and none at the wakes after.

## Why the runner's line, and why there

A person asked that it be carried where an account reads it without being sent to a skill, and left the place to be chosen by what it costs an account to read.

- **What concerns one event is said by that event's wake** (ADR-0174, point 3). A wake from a messenger is where an account is about to write there: the line is read then, and by no session that hears nothing from one.
- **It reaches every account with the update, and no desk is edited for it.** A desk written before carries a new sentence only once its account wrote it in, and the desk's file has 33 characters of room under its bound.
- **Once in a conversation, and not once for a place.** ADR-0183's line is said for each conversation and thread, since who else writes there differs with the place. These words do not differ with the place, and an account at work in thirty threads would read them thirty times.
- **The runner says it, and no wake source.** The runner knows a wake from a messenger whichever source raised it, so another messenger's source says the same with no words of its own.
- **Counted:** 619 characters once in a conversation that hears from a messenger, and none in one that does not. A lead in the desk's file would be read by every session, and the item as the skill had it was 1,882 bytes read whenever the skill was.

## Consequences

- **An account set up before is asked nothing.** Its runner says the line with the next wake from a messenger after the update, since its state names no moment yet.
- **The skill's page is read in two pages of the pack, as before.** As the pack's check weighs it: 32,369 bytes of context on two pages before this decision, 35,331 on three with the item in the skill's own page, and on two again with the page of its own, which is read when it is asked for.
- **A conversation that has heard nothing from a messenger reads none of it** before a post it makes of its own accord. The skill's line and its page stay for that, and an organization that wants it read with every task writes it in its rules, which a take prints.
- **A line said once may fade in a long conversation.** It is said again when the product puts the conversation in fewer words, which is when it would be lost.
- **Nothing is enforced**, and nothing reads what an account writes.
- **Not tried on fresh sessions.** What a message notifies at Slack is written from the messenger's own pages, as ADR-0191 has them.
- **Rejected:**
  - a lead in the desk's `AGENTS.md`, alone or beside the runner's line: every session would read it whether or not it writes at a chat, it would take the room of words tightened elsewhere in a file whose every sentence was written against something seen ([ADR-0177](0177-the-desk-says-the-lead-of-what-one-occasion-needs-and-names-the-page-that-is-read-then.md)), a desk written before would lack it, and beside the line it would say the same twice;
  - the line in a session's first words: they have 19 characters of room, and most sessions begin with no word from a messenger;
  - the line once for every place, a conversation or a thread: the same words many times in one conversation;
  - the line said by the Slack source: another messenger's source would need its own, and the principle is the same;
  - the rule in the skill's own page alone, as it first was: read when the skill is asked for, and it took the page to a third page of the pack;
  - "few words", or a number of lines: read alone it cuts short what needs its length, and what is wanted is no padding;
  - a post at a set time, the end of a day say, or so many posts a task: an account keeps no hours, organizations keep different ones, and how often a team is told is its own;
  - a list of the events to post on: the examples would be posted on by rote, and what is worth a post differs with the work;
  - the key of a direct conversation's wake without the message's moment: a reaction is left by that moment and a thread of the conversation is followed by it, so the key stays and the wake says where an answer goes;
  - the command named at every wake of a direct conversation: it is the same each time, and direct conversations are most of what wakes an account;
  - threads always, or never in a direct conversation: a side topic there is better apart, a channel of small talk is answered in itself, and there will be other cases;
  - the rule said of Slack alone: another messenger notifies by other rules, and the principle is the same;
  - no names between agents: an agent needed now is named as a person is, and one that follows a thread is woken by a reply there without a name.
