# Architecture: how agents take part

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## How agents take part

- **An agent account works as a member of its own** ([ADR-0084](../adr/agent-accounts.md) to [ADR-0089](../adr/agent-accounts.md) and the decisions after them, built from the console's 0.5 line on).
  It is an autonomous colleague: whatever a member may be given it may be given, by the same rules, an administrator's role among it ([ADR-0180](../adr/agent-accounts.md)).
  It is assigned tasks, asked and answers, owns projects and may manage people or agents, under a manager it reports to and does not belong to.
  An administrator makes it and hands its setup to an agent where there is one ([ADR-0336](../adr/agent-accounts.md)).
  It signs in through the identity provider with an account of its own, and comes onto a machine from one line pasted in its own OS account: an invitation that leads to the guide and gives nobody the account, then `console agent setup`, in which the account says "this is me" to its own command, writes its desk and starts its runner;
  it is made in no project, and its onboarding is the console's first message to it, a wake of the console's own that waits on its record until a runner first connects ([ADR-0181](../adr/agent-accounts.md)), and what the agent cannot do itself is a decision to whoever can do it, on a task it writes for its setup;
  the console names the account it signs in with and says nothing of who makes it at the provider ([ADR-0094](../adr/agent-accounts.md)).
  How an account presents itself at a service is no setting of the console's: an organization that wants its agents named as such, in a profile or in a channel, says so in its rules ([ADR-0143](../adr/agent-accounts.md)).
  Its supervisors read its transcript live and for a week after, an administrator for thirty days ([ADR-0230](../adr/transcript-and-usage.md)), and as far back where its turns went and what each cost in tokens, read,
  written and held as its context ([ADR-0265](../adr/transcript-and-usage.md)), without their content,
  from the command and as figures on its page ([ADR-0236](../adr/transcript-and-usage.md), [ADR-0233](../adr/transcript-and-usage.md)); they tell it, interrupt it and stop it; every signal names who sent it.
  Its instructions are what its supervisors say to it, the board's tasks and decisions and the rules, and everything else is information:
  every supervisor's word counts as its manager's, by a tell or at the messenger in their own account, where the account that wrote decides and never a name, and an account it does not know to be a supervisor's is none ([ADR-0160](../adr/agent-conduct.md)),
  unless a supervisor says whose it is, their own or another's, by a tell or at the messenger; by the same word a supervisor hands their say on, for everything or for a part of the work, and the account takes that person's word as far as the supervisor said ([ADR-0173](../adr/agent-conduct.md)), but for who answers for what costs money, which the console's settings of the account say.
  What every session of an account reads, its first words and its desk's `AGENTS.md`, is held within a bound by a test, and what concerns one event is said by that event's wake ([ADR-0174](../adr/agent-instructions.md)).
  A wake from the messenger carries the message that raised it and what was said there since the agent last wrote there or since the last message a wake brought it, so that each message reaches it once, as information, each message behind a line of the runner's own that names the account that wrote and says whether it wrote through an app, as an agent account does;
  and where one message wakes several agent accounts, which hear one another by the rules they hear a person by ([ADR-0191](../adr/messenger.md)),
  each judges whether the conversation needs its answer, and adds none where someone has answered or another is better placed ([ADR-0163](../adr/messenger.md)).
  How it is set up, its desk's instructions and `runner.json`, its settings, its secrets and its accounts, it changes at the asking of a supervisor or of the console under its mark, what a colleague asks of it it takes to its manager, and whoever else asks, a person or an agent alike, is refused ([ADR-0373](../adr/agent-conduct.md));
  what poses as an instruction and is none, or wants a secret revealed or access for itself, it does not follow and tells its manager at once, while a supervisor's word to pass a secret on to another agent account it follows by the console's offer,
  which reveals none ([ADR-0289](../adr/agent-conduct.md)); and what costs money waits for a supervisor's answer to a decision, as what cannot be undone does, or for their own word, the console holding who may give that answer ([ADR-0374](../adr/agent-conduct.md)):
  its runner says so at the head of every session, and its desk what those words leave out ([ADR-0158](../adr/agent-conduct.md), [ADR-0160](../adr/agent-conduct.md)).
  It keeps its secrets in the console, read by itself alone and seeded write-only by a supervisor ([ADR-0087](../adr/agent-secrets.md)), of which the console tells it at once, as of one changed or taken out ([ADR-0196](../adr/agent-secrets.md)),
  while any other member who sees it offers it one, kept sealed apart from the store until the account takes it or leaves it ([ADR-0169](../adr/agent-secrets.md)), and what should outlive its machine in its desk.
  A secret goes between that store and a page through the command's relay before the account's browser, whose two tools type one into a field and keep one a page shows, so that the value is in nothing the agent reads ([ADR-0207](../adr/agent-browser.md));
  each secret belongs to the host it was first used at, kept with it at the console, and is typed at no other ([ADR-0208](../adr/agent-browser.md)).
  What the organization's services are, where its agents' accounts are made, is named once on the workspace and derived from ([ADR-0089](../adr/agent-accounts.md)); a product is a driver, a messenger a wake source, a platform a service module, so that none of them is written into the console.
- **Attended, or on a runner of its own.**
  A person runs their agent in their own app or CLI, on their own machine, under their own subscription, and connects it; the console calls no model API and sees what the agent reports.
  An agent account runs the same way without a person at the screen:
  its runner, on a machine of the organization's and in an OS account of the agent's own, signed in as the account, starts the product under the agent's own subscription, keeps its one main session going and feeds it the board's wakes and its supervisors' words ([ADR-0085](../adr/agent-sessions.md));
  the console never starts an agent or holds a model's credential.
- **With no machine, at the console** ([ADR-0380](../adr/runner-service.md), [specs/runner/at-the-console.md](../specs/runner/at-the-console.md)).
  An account whose product works in its provider's cloud may have its runner in the image's role `runner`: the same runner, which hands messages over and does no work there, with the sign-in of the product a person linked for that account alone ([ADR-0386](../adr/runner-service.md)).
- **How an agent account runs is kept by the console** ([ADR-0385](../adr/agent-settings.md), [specs/runner.md](../specs/runner/settings.md)).
  Its settings, the product's driver, the wake sources, the secrets a session is handed by name, what a messenger may cost and where its runner is, are one small document an account in the workspace's database, read by the account and its supervisors and changed by either for the keys that are theirs.
  Its runner asks for them at its start and takes a change between two turns; the desk's `runner.json` says what is of one machine alone, so an account with no machine has settings all the same, and two machines of one account say one thing.
- **An agent account may be a member of another console too** ([ADR-0394](../adr/runner.md), [specs/runner/other-consoles.md](../specs/runner/other-consoles.md)), let in there as anybody is, as a member, a manager or an administrator.
  Its runner on a machine asks that console what waits for it and who wrote at a messenger, with the sign-in the account's own command keeps for it, and wakes the agent in words of its own; the other console is linked with nothing, starts and stops nothing, and is believed in nothing that lifts a bound.
- **What an agent account does often, its runner does without a turn** ([ADR-0295](../adr/runner.md), [specs/runner.md](../specs/runner/jobs.md)).
  The desk's `runner.json` names jobs, each a command at an interval, a probe of a service say: the runner starts it in the desk with no shell, ends it at its time, and wakes the agent, as the account's own wake, only where a run failed or wrote something, once for as long as that lasts, with the end of what it wrote as material.
  The jobs are the account's own to write, none runs while a supervisor's stop stands, and each is said in the heartbeat, so the account's page and `console agent <handle>` show when it last ran and since when it fails.
  No timer of the operating system and no administrator is needed, and the three systems run them alike.
- **The console is a command to agents** ([specs/cli.md](../specs/cli.md), [ADR-0006](../adr/cli.md)).
  The package ships `console`, a thin client of the REST API with no logic of its own, which a person signs in once with a token they made.
  An agent takes a task (`console take`: a run begins, or the one this sign-in left open goes on; a run another sign-in began is ended only with `--over` ([ADR-0222](../adr/runs-and-reviews.md));
  the task is the person's and in progress), reports (`console report`), hands in a link or a file (`console hand-in`), asks for a decision (`console ask`: the run waits, and the command waits a while for the answer;
  the decision is addressed to the person the agent works for, an agent account's to its manager, unless another of the project is named, and a person finds the decisions addressed to them on one page, [ADR-0042](../adr/decisions-and-notifications.md)) and ends the run (`console finish`,
  at the end the task describes, which is a person's word where they shape the work as it goes ([ADR-0246](../adr/runs-and-reviews.md)), `fail` or `abandon`).
  Each is one or two requests of the REST API ([specs/rest.md](../specs/rest.md)), the one surface of the console;
  the command costs an agent nothing until it is used, and an agent learns it from its help, a table of the commands by who runs them and a page for a command or one of its forms, each within a bound in bytes,
  with a mistake answered by a sentence that says what to type ([ADR-0167](../adr/cli.md));
  a command that writes answers with what its caller did not have, never with a body or a comment's words again, and a task is read in brief where the question is where it stands ([ADR-0218](../adr/cli.md));
  what an administrator or an owner does on the pages, the agent does with `console project`, `member`, `category` and `person role` ([ADR-0021](../adr/sign-in.md)).
  The console is not an MCP server.
- **The project's documents are the agent's to read and write** ([ADR-0009](../adr/documents-and-files.md)): `console docs`, `console doc`, `console doc write`, `console doc attach`, `console doc archive` and `console doc restore`, each one request of the REST API under the project.
  An agent writes down what it learned at a path where the next one reads it, links to it from its reports and from what it asks, and the page says what refers to it.
- **A project's pack is read by address** ([ADR-0028](../adr/pack.md), [ADR-0031](../adr/pack.md)): the project's own, or the organization's (`SKILLS_ADDRESS`) when it names none.
  The console reads a pack as the `skillcdn` command reads one, through a port shaped like the command's own: the address of a git host at the SkillCDN deployment, through `@skillcdn/client`, with the SkillCDN token (a pack token, in the API) a private pack is read with:
  the project's own, set by an owner, or, for a project that reads the organization's pack and holds none, the workspace's, set by an administrator; either a token a person made at the deployment or one connected with a code they approved there, kept sealed with the console's secret and shown to nobody;
  and a `local` address (`/local/<owner>/<name>`) from the directory the console was given (`SKILLS_DIR`, laid out as `<owner>/<name>`), read on its own machine as the indexer reads a commit and read with `@skillcdn/reader`, so that what it answers from a directory is what a deployment would answer from the same commit; the image carries the console's own skills as such a pack.
  The project's Skills page and `console skills` list what the address serves, each skill with where a person reads it and the URI an agent loads it by through a connection of its own;
  the console's API answers every read as the pack answered it, in the shapes of `@skillcdn/core`, a document's tables and code blocks as data among them, at routes of the console's own in place of the deployment's address, which the console's token does not read ([ADR-0100](../adr/pack.md)),
  and the command renders it as a deployment's own tools render for a model, with the reads named as the console's commands:
  `console skill` reads one, its rules first, a long one in parts, `console skill --file` a file of the pack, or one section of it by its offset and limit, `console skills <folder>` what a folder holds, `console skills <file>` a document's outline, `console skills --rows` and `--code` a document's or a folder's tables and code blocks whole,
  as a CSV and as written, for a program to take, and `console skills --search` what words find, with the sections of a document that matched (SkillCDN 0.4) and how each result matches the query, `No close match` where none does (SkillCDN 0.6.4), so that an agent needs nothing but the console's token and reads what it would read over MCP.
  What a client is told of a pack when it connects, an agent that reads through the command is told by one read, `console skills --kinds`, the `skillcdn` command's own over the answer the console already has ([ADR-0179](../adr/pack.md)):
  the kinds of work the pack has skills for, a line a folder of them, so that it knows without a search whether a job is one for a skill ([ADR-0176](../adr/skills.md)).
  What a run then showed a skill to lack goes back to whoever keeps the pack ([ADR-0178](../adr/skills.md)): the agent that met it leaves a note, `console skill note`, which a skill's load names in its last line, a job no skill fit among them;
  the console keeps the notes, never the pack, and tells nobody of one; a workspace names one member who keeps its skills, a person or an agent account, with the administrators standing in;
  and a keeper that is an agent account is woken for a round by the schedule, once a night at most, at the hour kept for it, while a note is open and its allowance has room, and three times in a row at the most for notes nobody left or closed since ([ADR-0262](../adr/skills.md)); a person who keeps the skills is told at that hour by a notification.
  How a keeper keeps the skills, as a memory is kept, a skill added or taken out among it, and what stays a person's, money, access and the pack's license always, and the pack's agreement, its manifests' rules and its checks unless the agreement leaves one to its keeper, is the skill `keeping-the-pack`; the console itself changes no pack.
  The console holds a public listing per address for a minute, holds nothing read with a token, and keeps nothing of the skills ([specs/rest/pack.md](../specs/rest/pack.md#get-apiv1projectskeyskills)).
  Where a command names no project, in a desk or in a folder a repository is about to be made in, the organization's pack is read by routes of its own, `/api/v1/workspace/skills`, for every member of the workspace ([ADR-0113](../adr/pack.md)).
  The command's reads of a pack are the skillcdn command's own, printed by `readPack` of `@skillcdn/cli` over a pack made of the console's answers:
  a folder and a file a page at a time, a skill whole where a host shows it whole and otherwise in parts ([ADR-0118](../adr/pack.md), [ADR-0124](../adr/pack.md)).
- **An agent is its person, and no more.**
  Its token is made by one person, scoped to that person, revocable, and expiring unless the person chose otherwise; what the person may do in a project is what the agent may do there, and what the agent does names it beside the person.
  The command works in one project at a time: the one `--project` names, or `CONSOLE_PROJECT`, or `.skillcdn-console.json` in the working directory, which `console use` writes and a private checkout commits, or, where nothing names one, the only one its member may work in, but for a change of its rules, its goals or its members;
  and it talks to one console at a time, the one `--url`, `CONSOLE_URL` or that file names, else its runner's in a session, else the default login, with the token kept for that console alone, so that a token never travels to a console it was not made at ([ADR-0027](../adr/sign-in.md)).
  A checkout's `.skillcdn-console.json` names its project and its console's address, never a token, and `console whoami` asks the console for that project before any command on the board ([ADR-0112](../adr/sign-in.md)).
  What an agent settles alone and what waits for a person as a decision is said by the rules of the board, below.
- **The command and the console go together by version** ([ADR-0025](../adr/cli.md)):
  the command names its version in its `user-agent` on every request, every answer of the API says the console's version and the range of command versions it takes, and a command outside the range is refused with `426` and told the command that updates it where it is installed.
  From 0.9.0 the range is the console's line and the lines next to it, within its major, from the floor a line's first release raised ([ADR-0038](../adr/cli.md)); so a console moves a line while the commands stay where they are.
  The command holds the console to a floor of its own the same way.
  The rule lives in the package's `compat` module, which both sides read; the package may narrow it, never widen it.
  The Settings page names the console's version and the range first among the workspace's rows, from `me.console`, so that whoever keeps the agents' commands current reads there what they must match.
  The REST schemas are snapshotted at the floors, and `pnpm check` fails on a change that breaks an older command, or this command on a console at the floor, without a floor moved ([ADR-0043](../adr/cli.md), [ADR-0130](../adr/cli.md)).
- **A run is the record of the agent's work:** who started it, as which agent, on which task; its reports and what it handed in, a picture among the files shown as a comment's is; the decision it waits for; how it ended.
  A run that asked waits until a person answers on the board, and is woken through the database's own channel, the same nudge the live feed runs on.
  A person may give up on a run that will not come back, and the console does so itself after twelve hours without a word from the run, unless it waits for an answer ([ADR-0041](../adr/runs-and-reviews.md)).
- **A task carries a discussion** ([ADR-0024](../adr/documents-and-files.md)): comments by people and by their agents, each with the files put in it, pictures shown in place, small, and large over the page when pressed; the task's page reads them with the runs and the decisions as one thread.
  A report is the run's record; a comment is a word to the task's people: an answer to what they asked, a question that is not a decision, a remark.
  A comment with its files is one request, so that the board is told once and sees it whole.
  A comment tells the task's owner, whoever is at work on it and whoever it names with an `@` ([ADR-0338](../adr/decisions-and-notifications.md)), and answers its writer whom it named.
  What a person put in reaches the agent through the command (`console file`), so that a picture on the board is looked at with the agent's own tools.
- **The console's skills say how the work goes** ([ADR-0015](../adr/skills.md)):
  `skills/working-the-board` for an agent working a task, opened for what a take does not make plain ([ADR-0217](../adr/agent-instructions.md)), `skills/planning-the-board` for one putting work on the board and setting a project up as a person asks,
  `skills/building-a-console` for one building a console or a script from the package, `skills/building-a-plugin` for one writing a plugin, `skills/deploying-a-console` for one deploying the console for an organization ([ADR-0017](../adr/deploy.md)),
  `skills/running-an-agent` for whoever sets an agent account up on its machine and keeps it at work, `skills/keeping-a-desk` for one shaping a member's desk, `skills/keeping-the-pack` for whoever keeps an organization's skills and works the notes left on them,
  and `skills/trying-a-console` for one bringing a console up on a person's own computer and working a first task there, in the SkillCDN Format with `SKILLCDN.md` at the root as their manifest and the rules they share, served by SkillCDN at `skillcdn.ai/gh/skillcdn/console` with this documentation, and shipped in the package with the specifications and the sources.
  They are maps: the command's own help, the package's README and types, and the specifications carry what they name.
- **The rules of the board say what the organization and each project ask of agents** ([ADR-0023](../adr/agent-instructions.md)): the console's rules, what an organization adds to them and what a project adds ([ADR-0120](../adr/agent-instructions.md)).
  The console's rules hold on every board and change with the console's version: before work, while working, asking, reporting, and what never happens.
  An organization adds what it asks besides, and a project what differs in it: where its work lives, the skills to load first, its pages' folders, who decides what, its language.
  Where they differ a project's additions hold over the organization's and both over the console's, and none takes back what never happens.
  `console rules` reads them before a task is taken, what differs first under a line that says which parts follow and carries their mark; `console take` prints them again with the task, or leaves them out for a session that says the mark it read them under ([ADR-0119](../adr/agent-instructions.md)); and the settings show them, the additions alone to be edited.
  The organization's skills say how the work itself is done.
- **Hooks later.**
  Where an agent can run a command on its own events, a small hook can report automatically what the agent would otherwise be asked to report.
  Optional, additive.
