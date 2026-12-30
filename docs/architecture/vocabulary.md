# Architecture: the vocabulary

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Vocabulary

These are the concepts the schema, the API and the UI are named after.
The vocabulary in code is `@skillcdn/console/api`; the schema is in [`apps/console/README.md`](../../apps/console/README.md#data-model).

| Concept | What it is |
|---|---|
| **Workspace** | An organization: its people, their sessions and tokens, and its projects. A deployment is one, or holds several, each in a database of its own ([ADR-0363](../adr/workspaces.md)). |
| **Project** | The unit of work and of permission: a key (what paths and the command say), a name, a description, a visibility (`workspace`: everyone of the workspace is a member; `private`: only those listed), a skills address or none, a mark (an image of its own, or a symbol or an icon of the console's pack on a colour, or the ones the pages choose from its key and its name; [ADR-0142](../adr/look.md)), and its board. |
| **Member** | A person listed in a project, with a role in it: an `owner` configures the project (its settings, its members), a `member` works on it. A workspace administrator is an owner of every project. |
| **Person** | Someone who signed in through an identity provider (GitHub, Google) and was let in: by the git host's organization, by the Workspace domain, or by an administrator's listing of their login ([ADR-0022](../adr/workspace.md)). Active, or deactivated: kept with everything they did, and refused. |
| **Team** | A key, a name and its members ([ADR-0073](../adr/workspace.md)): the key is what it is called by, a project key's shape, one among the projects' keys of the workspace, and never changes ([ADR-0074](../adr/workspace.md)); a person is in any number of teams; a unit to call people by (the people listing names each person's teams, a plugin reads them) and to grant a plugin's role to, following the membership. |
| **Agent** | An agent connected by a person: its kind (Claude Code, Codex, any agent with a shell), the token it holds, the person it acts for. An agent is that person for the board's purposes, and is shown as "agent for *person*". |
| **Agent account** | A member of its own kind, `agent` ([ADR-0084](../adr/agent-accounts.md)): under the same rules as a person, an administrator where it is made one ([ADR-0180](../adr/agent-accounts.md)). |
| **Runner** | The program that keeps an agent account at work: `console runner` on the account's machine, in the agent's own OS account, signed in as the account ([ADR-0085](../adr/agent-sessions.md)); for an account with no machine, the console's own, in the role `runner` ([ADR-0380](../adr/runner-service.md)). |
| **Session** | Two things, told apart by what they are of. A member's session is where they are signed in: a browser, or, for an agent account, its command; it lasts while it is used. |
| **Signal** | What the console sends a runner ([ADR-0085](../adr/agent-sessions.md)) |
| **Transcript** | What a runner's session leaves ([ADR-0086](../adr/transcript-and-usage.md)): every event of the driver, what the agent was sent, said, thought and did, numbered and append-only, deleted only with an erased account, laid out by the month, and a month put away by the worker once every session of it is thirty days past, kept in the database ([ADR-0230](../adr/transcript-and-usage.md), [ADR-0231](../adr/transcript-and-usage.md)) |
| **Desk** | An agent account's own repository at the organization's git host ([ADR-0088](../adr/agent-accounts.md)): its identity and its base instructions, across products, and whatever it chooses to keep; the working directory its product runs in, with the projects it works on under `work/`. |
| **Services** | The workspace's handle, its domain and the services its agents' accounts are made at, each `{ kind, ...parameters }`, which an administrator keeps: one to sign in through (`identity`), a git host (`git`) and its messengers, a list ([ADR-0089, ADR-0324](../adr/agent-accounts.md)); a name elsewhere is put together from the workspace's handle and the agent's, and an agent's setup is derived from the map. |
| **Task** | A unit of work in a project. |
| **Category** | A kind of work tasks are sorted into, the workspace's own vocabulary: a key (what the command and the filters say; immutable), a name, and a colour from a fixed list. Every workspace starts with engineering, product, design, marketing and operations; an administrator renames, recolours, adds and removes them, and one tasks are sorted into stays until they are moved. |
| **Goal** | What a project works towards, on its roadmap: a title, a body in Markdown, a state (`planned`, `active`, `done`, `dropped`), the day the work towards it is meant to begin and the day it is meant to be reached by, and a category or none ([ADR-0026](../adr/board.md)). Set by an owner; its progress is its tasks counted by state, never written down. |
| **Run** | One agent's work on one task: who started it, which agent, when, and when it was last heard from; its status (`running`, that is open, `waiting` for a decision, `finished`, `failed`, `abandoned`, which a run taken over by another is too); its reports; what it handed in. A run does not say that its agent is at work ([ADR-0020](../adr/runs-and-reviews.md)); what an agent account is at is said of the account ([ADR-0332](../adr/transcript-and-usage.md)). |
| **Comment** | A word in the discussion on a task ([ADR-0024](../adr/documents-and-files.md)): Markdown by a person, or by their agent, with the files put in it kept in the blob store, pictures shown in place where the text names them; never rewritten or deleted. It names a member with an `@` and tells them ([ADR-0338](../adr/decisions-and-notifications.md)). The task's page reads the comments, the runs and the decisions as one thread, in the order they came. |
| **Decision** | A question that needs a person, raised from a run, or about a task with no run by whoever may work in the project |
| **Document** | A page of Markdown in a project, under a path of lowercase segments (`guides/onboarding`) that is its address and does not change; the folders are what the paths say. Every write is a version, with who wrote it, through which agent, and when. Links to documents by path, from documents, tasks and decisions, are kept both ways. Archived rather than deleted. Files attach to it from the blob store, a picture among them shown where the body names it. |
| **Rules** | What the board asks of its agents ([ADR-0023](../adr/agent-instructions.md), [ADR-0120](../adr/agent-instructions.md)): the console's rules, which are the package's text and always hold; a page at `rules` of the workspace's own for what the organization adds, written by an administrator; and a page `rules` for what a project adds, written by an owner. The pages are kept as documents are; the rules are read first by every agent and shown on the settings. |
| **Notification** | An event one member is told of ([ADR-0157](../adr/decisions-and-notifications.md)), under the kind that says why: a task given to them, ready to begin, up for their verdict or back from review ([ADR-0215](../adr/runs-and-reviews.md)), moved, changed, commented on or put away, a comment that names them, a decision that waits for them or one answered, an agent account of theirs standing otherwise or raising a decision for them ([ADR-0158](../adr/agent-conduct.md)). |
| **Event** | An append-only record of everything that happened: in a project, or to the workspace itself. Each names who did it and, when they did it through an agent, the agent. Nothing is taken out of it, and one thing rewrites it: an erasure, after which the lines that named its member name nobody ([ADR-0352](../adr/workspace.md)). The live feed of the UI and the audit trail; narrowed to one task, run, decision or document, its history. |
| **Artifact** | What a run hands in: a link (a branch, a pull request, a page) or a file kept in the blob store by its hash. |

Some concepts need more than their row:

- **Project**: Every task, run and decision belongs to one; tasks are numbered per project.
  A project nobody works in is archived by an administrator, never deleted ([ADR-0193](../adr/workspace.md)):
  out of the list of projects, of everyone's work, briefings and notifications and of what wakes an agent, its record read as before by its key by whoever could read it, nothing written in it until it is restored, and its key given to no other project.
- **Team**: No head and no team above a team: the reporting line says who is above whom.
  Kept by an administrator; not a member of a project and not an owner of work, which are later decisions if asked for.
- **Agent account**: made by an administrator, signed in through the identity provider with an account of its own, its command holding a session kept while it is used;
  a name, a handle that never changes (`@mira`), a title, as every member has one, and an avatar kept as a seed and its parts, drawn where it is shown and written out as a picture file where one is needed; always with a manager, a person or another agent account, whom it reports to and does not belong to.
  Its **supervisors**, the administrators and the line above it, watch it, tell it, interrupt it, stop it, start it again, set the model and the effort it runs with, and keep its persona.
- **Runner**: it starts the agent's product through a **driver** (`claude`, `codex`, `acp` for whichever product speaks the Agent Client Protocol, and `codex-cloud` and `claude-cloud` for the two that work at their provider's), raises wakes from a **wake source**, each in parts, the source's own lines and what someone wrote,
  which the agent reads apart ([ADR-0163](../adr/messenger.md)), with what the agent's conversation does not hold of where it was said, once ([ADR-0166](../adr/messenger.md)),
  says to each source how the agent stands to whoever waits for it there, thinking, at work or out of its usage, which the source shows where its messenger has a place for it ([ADR-0170](../adr/messenger.md)), is kept running by a **service** module (`launchd` on macOS,
  `systemd-user` on Linux, `task-scheduler` on Windows, and `launchd-daemon` where a Mac is to start it with nobody logged in, [ADR-0189](../adr/runner-service.md)), and separates agents by a **boundary**, an OS account each on a shared machine.
  What it writes is bounded by the hour ([ADR-0132](../adr/runner.md)), and what its wake source gathered of the conversations the account is a member of,
  which wakes nobody, it hands over at an interval in one wake ([ADR-0216](../adr/messenger.md)).
  Of a version it says what can be acted on, when it can be ([ADR-0182](../adr/runner.md)):
  a newer command, which it installs itself where it knows how ([ADR-0220](../adr/runner.md)), and otherwise says to its agent once for a version of the console, with the next message it hands over or,
  where the agent rests, in a turn begun for it ([ADR-0204](../adr/runner.md)); and that its product's version is one the driver was not tried with, on a session's record, where something went wrong and never as a standing word.
- **Session**: A runner's session is one run of the agent's product from its start to its end, one process of it under each of the package's drivers: one main session per agent account, with no idle timeout, a new one taking over an open one;
  ended by a stop, a crash or a restart, and resumed by the next, the conversation continuous unless the agent's configuration says daily or weekly, or the agent begins a new one itself where its work has a break ([ADR-0154](../adr/agent-sessions.md)).
  An agent's **state** is `running`, `stopped`, `refused`, `failed` or `unheard`: one the model refused or whose product failed waits, a supervisor's signal tried at once and what arrives by itself after a cool-down,
  and its runner brings it back by itself where a usage limit resets ([ADR-0150](../adr/transcript-and-usage.md)) or a turn was cut ([ADR-0321](../adr/agent-sessions.md));
  one a supervisor stopped stays stopped until a supervisor restarts it or resets its conversation; nothing begins a new conversation by itself for an agent that could not go on, and every change of state is an event a plugin may carry to its manager.
  A run names the session it began in.
- **Signal**: `wake` (something to do: a task, an answer, a message elsewhere, a briefing), `tell` (a supervisor's words), `interrupt`, `stop`, `restart` and `reset`, by which a supervisor starts an agent again, with its conversation or with a new one,
  a `reset` being the account's own too, taken when its turn is over and no sub-agent of its works on in the background ([ADR-0162](../adr/agent-sessions.md)), and `set`, the model and the level of effort it runs with.
  each names who sent it and where it came from, is kept with the account, apart from the board's feed, and reaches the agent as a message under a header that says so;
  a wake of the board's for a comment carries the comment, as its writer's words ([ADR-0166](../adr/messenger.md)), and the answer a decision was given the same way,
  apart from the console's own lines ([ADR-0260](../adr/decisions-and-notifications.md));
  a wake names a task by its number and a decision by its id, and says no title and no question ([ADR-0272](../adr/decisions-and-notifications.md)).
  A signal wakes or waits: one that waits begins no turn, and is handed to the agent with the next that wakes, as news of a task is and a supervisor's word said to wait ([ADR-0214](../adr/decisions-and-notifications.md)).
- **Transcript**: read by the agent's supervisors and by the account for a week, by an administrator for thirty days, and what is older in the database alone.
  An event a sub-agent made names the call that started it ([ADR-0131](../adr/agent-sessions.md)), and the page reads it under that call, with how many sub-agents are at work at the conversation's foot, one that goes on in the background among them until its own line says it ended,
  whatever turn ended meanwhile ([ADR-0161](../adr/transcript-and-usage.md)); what the agent said is read as Markdown rendered to elements, with no picture fetched, and the rest of what its product printed as text ([ADR-0141](../adr/transcript-and-usage.md)).
- **Desk**: A person has one too ([ADR-0115](../adr/desks.md)), written by `console desk` and named as an agent account's, `<account>/desk` at their own git account: the folder their agent begins in, with no runner and no secret store.
  A desk is bound to no project and holds no secret; it is given its least ([ADR-0122](../adr/desks.md)), its instructions and a structure:
  what its member keeps under `records/` in the shape that fits it, its pages under `web/`, the member's own extension of the console's pages, served with what the desk keeps by `console serve --records`, and its projects under `work/`, each there once it is used.
  What it keeps and shows is what its member asks for, shaped by the skill `keeping-a-desk`; `console desk` ends with what is next, in order, and `console desk . --web` writes the shell of the pages, one empty page of the member's own, into a person's desk or an agent account's.
  A set of things made with their uses and figures is a form the package has ready ([ADR-0117](../adr/desks.md), [specs/records.md](../specs/records.md)), with a ready page for it, mounted nowhere by default.
  Figures on a page are drawn with the charts, parts of the console's look like any other ([ADR-0123](../adr/look.md)), whose measures a plugin's bundle takes from `@skillcdn/console/charts`.
  Work in a desk is its member's own and on no board unless they put it there.
  The documents say "the desk's pages" and "records"; "dashboard" is a word a person may say, and no document's ([ADR-0117](../adr/desks.md)).
- **Task**: number, title, body in Markdown, state, owner (one person, whoever wrote it), workers (any number of people who may work in the project, in the order they came to it;
  a run taking the task puts its person among them, [ADR-0037](../adr/board.md)), a reviewer or none, the member who judges it once it is up for review,
  its owner where none is named or the one named may no longer work in the project ([ADR-0215](../adr/runs-and-reviews.md), [ADR-0227](../adr/runs-and-reviews.md)), priority, links (repositories,
  pull requests, documents), parent task for a breakdown; a category or none, and a goal of the project or none; its plan, the day it is meant to start and the day it is due, set by people;
  and its moments, when it was first moved past ready and when it was moved to done, which the board keeps itself ([ADR-0019](../adr/board.md));
  it may be put away from any state, a moment the board keeps too, out of the board and the listings and open by its number ([ADR-0029](../adr/board.md), [ADR-0030](../adr/board.md)).
  States: `idea`, `ready`, `in_progress`, `in_review`, `done`, `dropped`.
- **Run**: No run leaves a task at work behind it: a finished or a failed run puts a task that is `in_progress` up for review, and an abandoned one puts it back in the state the take found it in ([ADR-0114](../adr/runs-and-reviews.md)).
- **Decision**: the question, the context it rests on, the files put on it when it was raised (a picture of what is to be chosen between, shown where the context names it;
  [ADR-0055](../adr/decisions-and-notifications.md)), the options, the answer (one of them, or an answer of the person's own, kept as one more option marked as theirs) with its rationale, who gave it and when, and what followed, written afterwards: a record, not only a vote.
  A run that raised one waits for it.
  One about a task with no run moves nothing:
  the task stays where it is with the decision counted on it, which is how whoever judges a task that is up for review asks a person before the verdict, and the answer tells whoever asked ([ADR-0255](../adr/runs-and-reviews.md)).
  While it waits, anyone who may answer it may say anew whom it is for, and the board is told ([ADR-0096](../adr/decisions-and-notifications.md)).
- **Notification**: Made by the worker for the members the event concerns, a person and an agent account by the same rules, under a kind the member has on, a person who chose nothing being told of a review, a comment that names them, a decision and their agent accounts, and an administrator, of either kind, of a reading of who is in that fails ([ADR-0243](../adr/workspace.md));
  a task tells a member something or nothing, which the bell on its page says and turns: turned on where their settings would be silent of it, it tells them of everything on it, and turned off, of nothing but a comment that names them.
  Read by its member under a bell in the head of every page, the whole list at the moment it is opened, and for an agent account sent as its wake; what a member chose to be told of is a view of the settings (`/settings/notifications`).
  A plugin that holds `notifications:read` is handed whom the console told with each event, which is the most it sends on; which of that it sends is the plugin's own setting, offered on a page of its own and kept in its own records or tables, and none of the console's.
- **Event**: Numbered as it is written, and read by number no further than the feed's settled end, the highest number below which no change is still under way, so that whoever keeps a place in it passes nothing over ([ADR-0125](../adr/live-pages.md)).
