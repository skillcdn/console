# Decisions

What is decided about the console and why, a page for each area.
A page says what holds today: an entry is edited when its decision changes, and git history keeps what it said before.

| Page | What it covers |
|---|---|
| [repository.md](repository.md) | What the console is and what it is measured by, its license, the working agreement and what the repository hands an agent, how the package is published and versioned, what a release keeps and how `pnpm check` holds it, the documentation a version leads to, and the listing in the directories of AI apps. |
| [deploy.md](deploy.md) | The one image and its roles, the database with its sessions and its indexes, the bucket, rotating the deployment's secret, the reference deployment, how a release reaches a host and what it waits for before it is published, and how an installation is moved between releases, backed up and restored. |
| [workspaces.md](workspaces.md) | Several workspaces in one deployment: the unit a process builds for each, the origin each is served at and the front door people sign in at, the database that names them, what keeps them apart and how much each may take, how the roles and the plugins work over all, its operator, and how a workspace comes in and leaves. |
| [sign-in.md](sign-in.md) | Who reaches the API and with what: the identity provider, sessions and the sign-ins that ended, tokens and what they may do, the token of a member who is out, connecting with a short code, and the logins the command keeps. |
| [workspace.md](workspace.md) | Who is in a workspace and who administers it, how the organization and the Workspace's directory are read for that, projects with who makes and archives them, who may see whom, the work email and teams, how a member who is out is erased, some days after it was asked for or at once by whoever runs the whole console, and what somebody outside wrote is removed, and that a workspace nobody is served stands still. |
| [board.md](board.md) | A task and its plan: the days and the moments, categories and goals, the owner and the workers, the archive, who did a thing and through which agent, what a change records; then how the pages read time, this week and the marks of a calendar. |
| [runs-and-reviews.md](runs-and-reviews.md) | What a run is and what ends it, what a take does to the run open on a task, and when a run is finished; then who judges a task, how a verdict is given, which tasks are a member's, and how a person is asked about a task under review. |
| [decisions-and-notifications.md](decisions-and-notifications.md) | A decision of the board: whom it is addressed to, whom it reaches and the files it carries; then who is told of what happens on the board, whom a comment names, who carries that out of the console, what a plugin asks of a member once, what wakes an agent account and what waits, and what a wake of the board's and a briefing say. |
| [what-broke.md](what-broke.md) | What broke or is about to end: how the console finds it, since when it counts, who is told and how often, and what goes without a word. |
| [documents-and-files.md](documents-and-files.md) | A project's documents, the characters a text may hold, what a page draws of Markdown and what it says it leaves out, the discussion on a task and the files put on the board, what is kept of a picture handed in and the preview drawn of it, and a picture a page names from elsewhere. |
| [pages.md](pages.md) | The pages of the default UI: their addresses and navigation, the languages the pages speak, how a moment is written, the front page with its tiles, and what a page says to somebody who is new. |
| [live-pages.md](live-pages.md) | What a page reads and what it leaves to the page that shows it, how a list that grows is counted, how the screen follows what others do, and the order the feeds are read in. |
| [look.md](look.md) | What the console's pages look like and how that look is kept: the stylesheet and its parts, the light ground, the width of a page, the brand, the charts and their colours, the icon pack, and an agent account's avatar. |
| [cli.md](cli.md) | The `console` command and the REST API behind it: why the console is no MCP server, how the command and the console go together by version, what holds the contract between them, the records of the names a release keeps, the shape of the commands and of what they print, and a console of one's own served by the command. |
| [desks.md](desks.md) | A desk is a member's own repository that their agent begins in: who has one and how it comes to be, the least every desk is given, what it keeps as files, and its pages. |
| [pack.md](pack.md) | How the console reads a pack: a project's and the organization's, a private one and how it is connected, its tables as data, and the command's reads. |
| [skills.md](skills.md) | The console's own skills and where they live, how a job begins with a skill of its kind, the notes on the organization's skills, and who keeps them. |
| [plugins.md](plugins.md) | What a plugin is: the package and its enabling, the capabilities it requires or can go without, the host process and its bounds, its data, its command and its jobs. |
| [plugin-outbound.md](plugin-outbound.md) | A plugin's requests to a service and their secrets: what the console seals of an answer, a value for each key, and what it withholds. |
| [plugin-permissions.md](plugin-permissions.md) | Who may do what through a plugin: the plugin as a principal and what it does for a person, its board project and the projects it reaches, what `board:read` opens, and the people it reads and names. |
| [plugin-frames.md](plugin-frames.md) | A plugin's pages and widgets as a person sees them: the sandboxed frame the console serves, the bridge it speaks over, what a frame holds and how a link leaves it, and the sizes a widget comes in. |
| [agent-accounts.md](agent-accounts.md) | An agent account as a member: its manager and its supervisors, where it administers, the account it signs in with and how a git host's is bound, the services a workspace names, its desk, how it comes onto a machine, its onboarding and its profiles, and how it gets ready to move. |
| [agent-settings.md](agent-settings.md) | How an agent account runs, kept by the console: the keys, whose word each is, how a runner takes them, how a change is asked of a supervisor, and what stays in a desk's `runner.json`. |
| [agent-instructions.md](agent-instructions.md) | The rules of a board and what a take prints, how what a person said is recorded, and the two texts every session of an agent account reads. |
| [agent-conduct.md](agent-conduct.md) | Whose word instructs an agent account, what it holds to and reports whoever asks, how it takes a colleague and somebody outside, what it passes on of a talk, what it does without asking, and what waits for an answer. |
| [agent-sessions.md](agent-sessions.md) | A runner's session with its product: the signals an agent account is sent and how they reach its product, when a message is recorded and delivered, files sent with a tell, what an account sends itself, what waits for the turn, a product that works elsewhere, and the drivers. |
| [runner.md](runner.md) | The runner as a process on an agent account's machine: its `runner.json`, jobs and bounds, the work that comes again, the other consoles it asks, how its command and product are kept current, what an update asks of the account, and the end of the product's sign-in. |
| [runner-service.md](runner-service.md) | The service that keeps a runner running, the administrator's part in installing it, what a runner says of what keeps it, what it measures of the machine, and the runner the console keeps itself, on no machine, with the sign-ins it works with. |
| [agent-secrets.md](agent-secrets.md) | An agent account's secret store, an offer of a secret, the page a person puts one in at, how a secret changes hands and what holds one in what an agent writes. |
| [agent-browser.md](agent-browser.md) | An agent account's browser, the relay before it that types a secret and keeps it at the host it belongs to, what the browser writes once a secret went through, and how a driver hands the relay to its product. |
| [messenger.md](messenger.md) | What wakes an agent account at a messenger and what a wake carries, whose account wrote and what is handed over gathered for it, where the account listens, how it answers and writes at a team's chat, and the status it shows. |
| [messenger-discord.md](messenger-discord.md) | Discord as a messenger: one application's bot for an agent account and its connection, what wakes it there, how it answers, and the status and the typing it shows. |
| [transcript-and-usage.md](transcript-and-usage.md) | What a session of an agent account leaves and what it costs: the transcript, the chain that holds it and its months, who reads how far back, how a conversation is shown, what the turns cost in tokens and what is not known of them, and the product's usage limit and allowance. |

Decisions about SkillCDN itself are made in the main repository's pages, never here.

## Reading

- Before you work in an area, or question how something in it is done, read its page: the table above says which, and it is one read.
- Code and documents cite a decision by its number.
  `git grep -n "^## .*ADR-0118" docs/adr` finds its entry, and the heading alone says what was decided.
  For one decision read the entry, the lines from its heading down to the next, and not the page.
- To find a decision by its subject, search the headings for a word: `git grep -n -i "^## ADR.*secret" docs/adr`.
  All the headings at once are as long as a page.
- An entry says what holds and what was turned down, never what held before: `git log -L '/^## ADR-0118/,/^## /:docs/adr/pack.md'` shows how an entry changed.
- Until 2026-12-22 a decision was a file of its own that was never edited, with its context and its measurements.
  Those 302 records are in git: `git show c2770bb7:docs/adr/` lists them, and a link of a version released before then leads to one of them.

## What gets an entry

A decision that is expensive to undo, or that someone would reasonably propose to undo: a dependency the system is built around, a boundary between workspaces, a stored format or a data model, the shape of a public contract, a security rule, a rule of how we work.

Behaviour is not a decision: what a command answers, a limit, a default, a wording.
It is written once, in the specification ([docs/README.md](../README.md) says which document that is), and the commit that changes it says why.
Where the next editor would otherwise undo it, a comment at the code says why as well.

A change of behaviour gets an entry all the same when you turned down an alternative the next person would try: the way that looks simpler, or the one a reader of the code reaches for first.
The entry is then what was chosen and its `Rejected:` line, which saves that attempt.

When in doubt, ask two things.
Would the entry have to be edited whenever the behaviour is tuned?
Then it is behaviour.
Did you choose against an alternative that someone will propose again?
Then it is a decision, however small the behaviour.

## Writing an entry

```markdown
## ADR-NNNN: <what is decided, as a statement under 100 characters>

<What was chosen, at the level someone would have to undo. One to three sentences.>
Why: <the reason that decided it.>
Rejected: <what was turned down and why, a clause each; only what someone would propose again.>
Open: <a question left open. Leave the line out when there is none.>
Spec: [rest.md](../specs/rest.md), "<section>".
```

- **A new decision** takes the next number, which `node scripts/check-decisions.mjs --next` prints, and goes on the page of its area.
  If two changes take the same number, the one that lands second takes the next.
- **A decision that changes** is edited where it stands, in the commit that changes the behaviour.
  The entry then says what holds, and the commit says what it replaced: no second entry, no note of what it was.
  Its number stays, so what cites it stays right.
- **A decision that is gone** is deleted, with what cites it.
- An entry holds no behaviour in detail (no field names, no values, no edge cases: name a constant, never its value), no history and no measurements.
  600 to 1,300 characters is usual.
  `pnpm check` warns above 1,400 and fails above 2,000, counted without the `Spec:` line, and it holds a page under 24 KiB: split the area before that.
- Records that changed one rule after another are one entry, whose heading carries every number: `## ADR-0207, ADR-0254, ADR-0258: ...`.
- One sentence per line.
  Cite another decision as plain `ADR-NNNN`, and cite the one an entry rests on even where the two stand on one page: a page is split when it grows.
  Link a specification by its path and name the section in quotes, as its heading is written: `pnpm check` holds the file and the section to be there.
  A file the pack leaves out (`exclude` in `SKILLCDN.md`) is named by its path from the root in backticks, since a link to it leads a reader of the pack nowhere.
- From another document, link the page: `[ADR-0118](../adr/pack.md)`.
  In code, the number alone, after the sentence that says what the code does: `(ADR-0118)`.
- This repository is public: no business reasoning, no operations details, no comparisons with other products.
