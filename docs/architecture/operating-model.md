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
  An agent is a person's own process, working the board through the `console` command with a token that person made ([ADR-0004](../adr/sign-in.md), [ADR-0006](../adr/cli.md)).
  The console sees what the agent reports and hands in.
  An agent account's runner, on the agent's own machine, signed in as the account and under the agent's own subscription, starts its agent when the board has work for it and feeds it what its supervisors say ([ADR-0085](../adr/agent-sessions.md)); the console still starts none and holds no credential of a model's.
  One account is otherwise, where an organization chooses it: with no machine, its product at work in its provider's cloud, it has its runner at the console, which hands messages over with the sign-in a person linked for it ([ADR-0380](../adr/runner-service.md), [ADR-0386](../adr/runner-service.md)).
  Which plan of a product covers an agent account is the organization's to confirm with the product.
- **Nobody touches the database.**
  People hold sessions, a person's agent a token and an agent account's command a session of its own; all reach the board through the REST API, and every request is decided at the edge.
  The one database credential is the server's.
- **Identity comes from a provider; membership and roles are the console's** ([ADR-0005](../adr/sign-in.md)): GitHub and Google Workspace today, more as adapters.
  What a person may do, and what their agents may do, is kept here.
- **What a person must do has a page** ([ADR-0184](../adr/agent-secrets.md)).
  Many who use a console are no developers and have no terminal: the command is the way of developers, of automation and of agents.
  Whatever only a person may do, a decision answered, a consent given, a secret put in where an agent must not see it pass, is done at a page, and what tells a person to do it, a skill, a task the console writes, a guide, names the page by its address and no command to run.
  So a supervisor puts a secret of an agent account in on its page, under Settings, typed unseen or as the text of a file chosen there, and whoever supervises it not offers one at the same address.
  A supervisor records there what the account is called at a service elsewhere, and reads under its secrets the record of its store: who put in, read or removed which secret.
  Beside the account's conversation a supervisor wakes it, with a line of words where it helps, while it is not stopped; a stopped account is offered the restart in its place.
  And the notes on the skills are a view of the settings, `/settings/skill-notes`: everyone's for whoever keeps the skills and for an administrator, their own for anyone else, an open one closed there with what became of it;
  who keeps the skills and the hour of the round are facts of the workspace's settings, which an administrator changes at `/settings?skills` ([ADR-0195](../adr/skills.md)).

## What the console is measured by

Agent accounts are what the console is for, and an agent pays for its work by reading: every turn reads its conversation again, so what a day costs an account is its turns multiplied by what each one carries.
The console is measured, before a feature's own merit, by what it costs an agent account to be told of something, to read what it needs and to hand its work over,
and by how few steps bring a person and an agent account together ([ADR-0213](../adr/repository.md)).
The goal is a team whose joint work costs no more than the work itself: an account's allowance goes to the task, a person's attention to what only a person decides.
What follows from it:

- **A turn begins for what asks something of the account.**
  A signal wakes or waits ([ADR-0214](../adr/decisions-and-notifications.md)): work to begin, a comment, a decision, an answer and a verdict to give wake it; news of a task waits, and is read with whatever wakes the account next.
  At a messenger, what is said to the account wakes it, and everything else written where it is a member is gathered and handed over at an interval ([ADR-0216](../adr/messenger.md)).
  What someone outside the console says to it is handed over gathered too, until the account answers there or says otherwise of the writer ([ADR-0354](../adr/messenger.md), [ADR-0355](../adr/messenger.md)).
- **One event is told once, where its record is.**
  A task up for review wakes whoever judges it, with the words its run ended with, and the verdict is one act that tells the worker ([ADR-0215](../adr/runs-and-reviews.md));
  a judge who needs a person's word first asks it as a decision about the task, with no run, and is woken by the answer ([ADR-0255](../adr/runs-and-reviews.md)); nothing asks a member to say elsewhere what the board told.
- **A hand-over is direct.**
  Whoever must act next is told by the act that makes it their turn, with what they need, and no member stands between two others only to pass a word on.
- **A person is asked where they are.**
  The question reaches them whole, and they answer in one act ([ADR-0184](../adr/agent-secrets.md)).
- **What is read is bounded.**
  What every session reads is held within a bound by a test ([ADR-0174](../adr/agent-instructions.md)), a run is worked from what a take prints, with nothing read first ([ADR-0217](../adr/agent-instructions.md)),
  and a command that writes answers with what its caller did not have ([ADR-0218](../adr/cli.md)).
- **A mechanism before a rule.**
  Where the console can make the cheap way the way things go, it does, and adds no sentence for accounts to read and follow.
- **The console knows no shape of a team.**
  It knows members, a reporting line, and a task's owner, workers and reviewer.
  Which disciplines a team has and who reviews what are the team's own, said in its rules and its skills.

A change to what accounts are told, read or hand over, or to a step a person takes, says what it costs before and after, in counts.
