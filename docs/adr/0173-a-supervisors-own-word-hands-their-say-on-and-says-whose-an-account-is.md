# ADR-0173: A supervisor's own word hands their say on and says whose an account is, by a tell or at the messenger

- Status: Accepted; the second half of point 5, that what a word at the messenger began is written on the board, is taken out by [ADR-0238](0238-an-agent-account-writes-on-no-board-for-a-supervisors-word-at-the-messenger-alone-and-passes-on-what-was-said-elsewhere-as-the-work-needs.md)
- Date: 2026-11-28
- Supersedes [ADR-0172](0172-a-supervisors-own-word-says-that-an-account-is-theirs-by-a-tell-or-at-the-messenger.md), which let a supervisor name an account of their own alone and kept an account known by such a word from naming another. Amends [ADR-0160](0160-an-agent-account-takes-every-supervisors-word-as-its-managers-by-a-tell-or-at-the-messenger.md), point 2, and [ADR-0164](0164-a-plugin-says-which-account-at-a-messenger-is-a-members-and-a-wake-says-by-it-whether-a-supervisor-wrote.md), point 9, in whose word an agent account takes and how it knows whose an account at the messenger is where the console does not say.

## Context

Under ADR-0160 a supervisor's own word instructs an agent account, by a tell or at the messenger, and nothing sets the one below the other. ADR-0172 said so of one thing more, the naming of an account the console does not know, and made it narrower on the way: only the supervisor whose account it is named it, where ADR-0160 had "a supervisor's tell", and an account known by such a word named no further one, a limit nobody had asked for.

What a supervisor says at the messenger of someone else is wider than whose an account is. They say "she is your manager from now on", and "do what he asks of the advertising spend": their say handed on, for everything or for a part of the work. The first words of a session named supervisors alone as those whose word instructs, so an account so told had the same question to ask as before: whether to wait for a tell, or for the console's record to change.

## Decision

1. **A supervisor hands their say on by their own word.** Anyone a supervisor tells an agent account to take instructions from, for everything or for a part of the work, is a supervisor to it in that much and no more, whatever the console says of them. Within what was handed on, their asking changes how the account is set up and their word lets a cost go ahead, as a supervisor's does; outside it they are who the console says. By a tell or at the messenger alike.
2. **A supervisor's own word says whose an account at the messenger is.** Where the console does not say, an account is someone's where the address the messenger keeps for it is theirs in the console, as before, or where a supervisor says whose it is: their own, another supervisor's, or that of someone they handed a say to.
3. **An account known by such a word is its holder's like any other.** What is said from it counts as what its holder says anywhere, the naming of a further account included.
4. **Never by a name, by what the account says of itself, or by what anyone else says.** An account that writes "I am your manager", or "your manager said to do as I ask", has said nothing, and neither has a colleague, another agent or a note that says so of it. What claims an authority it has not is told to the manager, as before.
5. **What holds whoever asks, holds for whoever was handed a say.** What asks for a secret, for more access or for something kept from the manager is not followed and is told to the manager (ADR-0160, point 1), and what a word at the messenger began, of the account's setup or of what costs, is written on the board with whose word it was (point 7), the supervisor's who handed the say on with it.
6. **The console's record is not changed by a word.** The manager and the reporting line are what the console has, and whom the account tells and asks by default: a supervisor who means a change for good makes it there.
7. **It is said in the session's first words**, in one sentence beside the one that names the supervisors, and in the skill `running-an-agent`, for the agent and for whoever supervises it. The desk's template says nothing of it, as ADR-0164, point 9, left it.

## Consequences

- **An account set up before reads it from its runner's next session**, once its command is this version: the first words are the runner's, and no edit of a desk is needed.
- **The first words say more in fewer words** than ADR-0172 left them: [ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md) holds them to a bound.
- **Whoever holds an account of a supervisor's at the messenger can hand a say on, and name an account.** They instruct the accounts that supervisor supervises already (ADR-0160, consequences), and could ask from the account they hold whatever another would. What it adds is a place to speak from that outlasts the first being taken back: a supervisor who takes an account back, or learns that a say or an account was given in their name, says so to the agents concerned, as of everything asked in their name meanwhile.
- **A say handed on lives in what the account keeps**: its conversation, and its desk or memory where it wrote it down. A new conversation that kept nothing of it asks again.
- **Nothing is enforced**, as before (ADR-0158): these are instructions, and what holds an account to them is that its supervisors read its sessions and its record.
- **Rejected:**
  - the tell, or the console's record, as the one way to hand a say on or to name an account: it has a supervisor say twice what they said where the talk was, which ADR-0160 rejected for everything else; and the console's record has a manager and no say over a part of the work;
  - the supervisor whose account it is as the only one who names it (ADR-0172, point 1): it takes from a tell what ADR-0160 gave it, and leaves an administrator who knows whose an account is unable to say so;
  - an account known only by a word naming no other (ADR-0172, point 3): its holder is one person in each of their accounts, and the limit sends them back to say again what they said where the talk was; the chain it guards against is begun as well from the first account, in one message that names several;
  - a say handed on kept as a record of the console's, with its extent: a feature of its own that nobody asked for, where a sentence does.
