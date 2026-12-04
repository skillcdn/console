# ADR-0198: The desk names the way a secret changes hands, a passing value goes the way its person chose, and a token is one for a service

- Status: Accepted
- Date: 2026-12-04
- Amends [ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md) in one thing: that an agent hands a person the address of the account's page, and no command, is said in the desk's `AGENTS.md` too, which that decision left to the task and the skill.

## Context

Three rules of an agent account's desk on secrets were read by its sessions otherwise than they were meant, each seen on accounts at work.

- **The way was not where the agent looked.** An account asked to pass a token on to another agent answered that the console has no way to give a member a secret. `console agent secret <handle> <name> --offer` ([ADR-0169](0169-a-member-offers-an-agent-account-a-secret-and-the-account-takes-it-or-leaves-it.md)) was there, under the commands of an agent account, while the top of the help named the store alone and the desk said only what an agent refuses. Another account, asking a person for a token, told them a command to run, where ADR-0184 has it hand them the address of its page. ADR-0184 kept that sentence out of the desk for the bound and left it to the skill, which a session does not read again at the moment it asks.
- **Every value was one kind of secret.** "Never in a file, a message, a task or this desk" held a code that is used once, and a password changed at the first sign-in, as it holds a key that lasts. A person who chose to send such a value in a chat was refused by the agent, and the work waited for a store nobody needed.
- **"No more reach than the work asks for" was read as a token for each piece of work.** An account whose command-line tool was signed in as itself made a token for every repository it worked in, each with less reach than the sign-in it held already.

## Decision

1. **A lasting secret is kept in the store, and a passing value goes the way its person chose.** A secret that lasts, a password above all, is in the console's secret store or where a command-line tool keeps its own sign-in, and in no file, message, task or desk. A value used once or soon changed, a code or a temporary password, is given and taken the way its person chose, a chat included: the agent does not refuse that way.
2. **The desk names the two ways a lasting secret changes hands.** From a person: the address of the account's settings page, written whole, with the name to use, and no command (ADR-0184); the desk writes the address with the console's own and the account's handle. To another agent account: an offer, `console agent secret <handle> <name> --offer` (ADR-0169), and no message.
3. **The help shows the offer where the store is.** The row of `secrets` and `secret` in `console help` says what the account was offered and names the offer to another; the page of `console agent secret` begins with the page a person uses.
4. **A tool that signs in as the account comes before a token, and a token is one for a service.** Where a tool signs in as the account itself, as its git host's does, the agent uses it and makes no token. A token it makes is one for a service, not one for each task, without an end where the service lets it choose, as before.
5. **The skill says the same, the asking first.** `running-an-agent` begins its paragraph on secrets with what an agent hands a person and how a member gives one, and `references/your-first-task.md` says of a key what the desk says.

## Consequences

- The desk's `AGENTS.md` says more of secrets in the same section, within its bound ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): the sentences are of what every session meets, an asking and a giving, and each was missed without them.
- A temporary password or a code sent in a chat is in that chat's history. That is its person's choice, for a value that is spent or changed soon after; a value that lasts still has one place.
- A token for a service reaches further than one cut to a task. The sign-in the account holds at that service reaches as far already, and one token is one value to keep, to rotate and to end.
- **Rejected:**
  - a rule by kind of value in more words, which codes and how soon: the agent judges, and a rule that long is not read;
  - leaving the sentence out of the desk, as ADR-0184 had it: seen not to hold, as above;
  - a way for the agent to refuse a passing value all the same: the way is its person's to choose.
