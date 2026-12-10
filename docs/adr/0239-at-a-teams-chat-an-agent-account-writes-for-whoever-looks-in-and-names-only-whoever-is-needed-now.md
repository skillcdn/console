# ADR-0239: At a team's chat an agent account writes for whoever looks in, and names only whoever is needed now

- Status: Accepted
- Date: 2026-12-10
- Adds to [ADR-0183](0183-an-agent-account-acts-without-a-word-where-a-word-would-only-cost-a-reaction-for-a-notice-and-a-window-for-a-sign-in.md), point 1 (a reaction where a word would only cost), to [ADR-0191](0191-a-wake-at-the-messenger-follows-the-messengers-own-rules-of-notification-whoever-wrote-and-the-source-keeps-the-threads-an-account-follows.md) (what a member is notified of at the messenger, read here from the writer's side) and to [ADR-0238](0238-an-agent-account-writes-on-no-board-for-a-supervisors-word-at-the-messenger-alone-and-passes-on-what-was-said-elsewhere-as-the-work-needs.md) (how an account speaks with the people it works with).

## Context

An agent account works where a team talks. Asked of the console by a person who reads the channels agent accounts work in: that whoever looks into a channel now and then sees the course of the work at a glance, and that nobody is called for nothing.

What an account writes decides both, and a name does more than it looks. Whoever is named is told at once, and whoever is not reads it later. A name can also go on calling: at Slack a member named once in a thread follows it, and every reply after it notifies them. ADR-0191 has those rules, since they are what wakes an account; nothing said them to an account as what its own messages do to others.

Two things shaped the words. The console may speak to other messengers than its first, so the rule names none. And an account keeps no hours, while organizations keep different ones: nothing here may read as the start or the end of a day.

## Decision

1. **What an account shares of its work follows the work's own progress, never the clock.** Which turn of it is worth a post is the account's to judge: a piece chosen, done, blocked or handed over may be. These are examples, and no list of events to post on.
2. **A new piece of work, or such a turn, is a post of its own, and the back-and-forth on it goes in that post's thread.** A channel then reads as the work's course, a post a step. A thread holds its topic, and one that runs long on one topic is as it should be. Where another topic comes up in it, whoever raised it, the account takes that one to a post of its own where it belongs, with a link back where that helps, and says nothing of where it should have been written: people mix topics too, and are shown the way, not told it.
3. **No message that adds nothing.** Where a reaction says enough, that a message was read, is agreed to or was done, the account leaves the reaction. ADR-0183, point 1, had it for a notice.
4. **A message is as long as its matter needs, and is not padded; pictures freely where they help, and a task by its page.** A plan, an explanation someone asked for, a review someone is to read there take their room: the intent is no padding, and never shortness for its own sake. What the board or a page holds already is linked and not said again, as [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md) has it of a task's detail, its review and its verdict. A task of a board is linked by the address of its page at the console, never by a bare number.
5. **A name is for whoever is needed right away, a person or an agent alike, and nobody is named for what can wait.** Whoever is named sees it at once, and whoever is not sees it when they next look. A call of everyone is for what everyone must know at once. Now or later is what the reader needs, and never the hour of the day.
6. **An account weighs what its message notifies, as the messenger has it.** These are ADR-0191's rules read from the writer's side, and each messenger's page says its own; Slack's does now. The case to weigh is a name that has its member called by every later reply of a thread, where a post of its own, or a reaction, calls them once or not at all.
7. **It is an intent that points an account's judgment, said by the skill `running-an-agent` on a page of its own**, `references/at-a-teams-chat.md`, which names no messenger and which the skill names in a line, with a section of the Slack page for what a message notifies there. The skill's own page is read whole, in pages of the pack, and holds what every account needs of its setup: with this in it as an item it came to a third page, and with it on a page of its own it is read in two, as before. The sentence that asked an account for "a few lines" at the messenger, in the skill's item on a message that wakes several, is taken into that page and says what point 4 says. The desk's `AGENTS.md` and a session's first words say none of it: ADR-0213 rejected rules of conduct in every session's reading, and the desk's file has 33 characters of room under its bound ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)).
8. **A supervisor's own word, and an organization's rules, come first.** How a team talks is its own (ADR-0213).

## Consequences

- **It is read at three moments, and at no other by itself**: when an account sets its messenger up, on the Slack page its first task names; after the update, whose changeset hands the short of it to every account set up before; and when the skill's page of it is opened. What an account needs of it later, it keeps in its desk or its memory, as it judges. A conversation begun since reads none of it unasked.
- **Not decided: whether a wake of the messenger says the short of it, once for a place in a conversation**, as ADR-0183 has the reaction said. It would be read where it matters, by every account, with no edit of a desk. It changes what every wake carries, and is argued from counts (ADR-0213, point 11).
- **An organization that wants it read with every task writes it in its rules**, which a take prints.
- **Nothing is enforced**, and nothing reads what an account writes.
- **Not tried on fresh sessions.** What a message notifies at Slack is written from the messenger's own pages, as ADR-0191 has them.
- **Rejected:**
  - a post at a set time, the end of a day say, or so many posts a task: an account keeps no hours, organizations keep different ones, and how often a team is told is its own;
  - a list of the events to post on: the examples would be posted on by rote, and what is worth a post differs with the work;
  - a lead in the desk's file, in the room of words tightened elsewhere in it: each sentence there was written against something seen ([ADR-0177](0177-the-desk-says-the-lead-of-what-one-occasion-needs-and-names-the-page-that-is-read-then.md)), and it would be a rule of conduct in every session's reading;
  - the rule said of Slack alone: another messenger notifies by other rules, and the principle is the same;
  - no names between agents: an agent needed now is named as a person is, and one that follows a thread is woken by a reply there without a name.
