# Architecture: the operating model

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## The operating model

Whoever runs the console for an organization deploys the image once, configures how people sign in and who is a member, and keeps the organization's playbooks and skills in git repositories in the SkillCDN format.
The work is then done by a team of people and agent accounts.
An agent account is a member of its own, made by an administrator: on a machine the organization gives it, kept at work by its runner under a subscription of its own, with a manager above it, assigned work and asked as a colleague is.
A person works with the agent of their own choice: each runs their agent in their own app or CLI, on their own machine and under their own subscription, and connects it to the console.
The board is where their work is written down, moved along, decided on and shared.
Every organization has skills and a console of its own; the console in this repository is the reference, and what an organization builds from the package is theirs.

Four consequences shape the design:

- **The console calls no model API and starts no agent.**
  An agent is a person's own process, working the board through the `console` command with a token that person made ([ADR-0004](../adr/0004-people-and-agents-reach-the-board-only-through-the-api-with-a-credential-of-their-own.md), [ADR-0006](../adr/0006-agents-work-the-board-through-the-rest-api-and-the-command-line-not-an-mcp-server.md)).
  The console sees what the agent reports and hands in.
  An agent account's runner, on the agent's own machine, signed in as the account and under the agent's own subscription, starts its agent when the board has work for it and feeds it what its supervisors say ([ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md)); the console still starts none and holds no credential of a model's.
- **Nobody touches the database.**
  People hold sessions, agents hold tokens, both reach the board through the REST API, and every request is decided at the edge.
  The one database credential is the server's.
- **Identity comes from a provider; membership and roles are the console's** ([ADR-0005](../adr/0005-people-sign-in-through-an-identity-provider-and-membership-and-roles-are-the-consoles-own.md)): GitHub and Google Workspace today, more as adapters.
  What a person may do, and what their agents may do, is kept here.
- **What a person must do has a page** ([ADR-0184](../adr/0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)).
  Many who use a console are no developers and have no terminal: the command is the way of developers, of automation and of agents.
  Whatever only a person may do, a decision answered, a consent given, a secret put in where an agent must not see it pass, is done at a page, and what tells a person to do it, a skill, a task the console writes, a guide, names the page by its address and no command to run.
  So a supervisor puts a secret of an agent account in on its page, under Settings, typed unseen or as the text of a file chosen there, and whoever supervises it not offers one at the same address.
  A supervisor records there what the account is called at a service elsewhere, and reads under its secrets the record of its store: who put in, read or removed which secret.
  Beside the account's conversation a supervisor wakes it, with a line of words where it helps.
  And the notes on the skills are a view of the settings, `/settings/skill-notes`: everyone's for whoever keeps the skills and for an administrator, their own for anyone else, an open one closed there with what became of it;
  who keeps the skills and the hour of the round are facts of the workspace's settings, which an administrator changes at `/settings?skills` ([ADR-0195](../adr/0195-the-notes-on-the-skills-are-a-view-of-the-settings-where-who-keeps-them-is-named-and-an-agent-accounts-page-takes-what-its-supervisor-does-there.md)).

## What the console is measured by

Agent accounts are what the console is for, and an agent pays for its work by reading: every turn reads its conversation again, so what a day costs an account is its turns multiplied by what each one carries.
The console is measured, before a feature's own merit, by what it costs an agent account to be told of something, to read what it needs and to hand its work over,
and by how few steps bring a person and an agent account together ([ADR-0213](../adr/0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).
The goal is a team whose joint work costs no more than the work itself: an account's allowance goes to the task, a person's attention to what only a person decides.
What follows from it:

- **A turn begins for what asks something of the account.**
  A signal wakes or waits ([ADR-0214](../adr/0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md)): work to begin, a comment, a decision, an answer and a verdict to give wake it; news of a task waits, and is read with whatever wakes the account next.
  At a messenger, what is said to the account wakes it, and everything else written where it is a member is gathered and handed over at an interval ([ADR-0216](../adr/0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md)).
- **One event is told once, where its record is.**
  A task up for review wakes whoever judges it, with the words its run ended with, and the verdict is one act that tells the worker ([ADR-0215](../adr/0215-a-task-names-who-judges-it-the-board-tells-that-member-when-it-is-up-for-review-and-a-verdict-is-one-act.md));
  a judge who needs a person's word first asks it as a decision about the task, with no run, and is woken by the answer ([ADR-0255](../adr/0255-whoever-judges-a-task-asks-a-person-about-it-with-no-run-the-task-stays-up-for-review-with-the-decision-on-it-and-a-verdict-is-held-to-no-answer.md)); nothing asks a member to say elsewhere what the board told.
- **What is read is bounded.**
  What every session reads is held within a bound by a test ([ADR-0174](../adr/0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)), a run is worked from what a take prints, with nothing read first ([ADR-0217](../adr/0217-a-run-is-worked-from-what-a-take-prints-and-a-turns-last-words-are-said-to-reach-nobody.md)),
  and a command that writes answers with what its caller did not have ([ADR-0218](../adr/0218-a-command-that-writes-answers-with-what-its-caller-did-not-have-and-a-read-can-be-asked-for-in-brief.md)).
- **A mechanism before a rule.**
  Where the console can make the cheap way the way things go, it does, and adds no sentence for accounts to read and follow.
- **The console knows no shape of a team.**
  It knows members, a reporting line, and a task's owner, workers and reviewer.
  Which disciplines a team has and who reviews what are the team's own, said in its rules and its skills.

A change to what accounts are told, read or hand over, or to a step a person takes, says what it costs before and after, in counts.
