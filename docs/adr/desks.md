# Decisions: desks

A desk is a member's own repository that their agent begins in: who has one and how it comes to be, the least every desk is given, what it keeps as files, and its pages.
How an agent account's desk comes onto a machine is in [agent-accounts.md](agent-accounts.md), and what a desk's `AGENTS.md` says to an agent account in [agent-instructions.md](agent-instructions.md).
The console of one's own that a desk's pages are, and how the command serves it, is in [cli.md](cli.md).
How these pages are kept is in [README.md](README.md).

## ADR-0115: Every member may have a desk, a repository of their own that a command writes and a skill sets up

Every member may have a desk, a person as well as an agent account (ADR-0088): a private repository at their own git account, named as an agent account's, that their agent begins in and that keeps what should outlive a session.
A person's desk has no runner and no secret store, no desk holds a secret, and none is bound to a project: a board command run there names one, and a checkout under it carries its own binding.
`console desk` writes the package's template for the person it is signed in as and stops: making the repository and its remote is a skill's of the organization's pack, which the command names by a search and never by a path.
Why: a session begun in a folder that is no checkout is sent to the console by nothing, and what a person wants an agent to keep has no home that is theirs and that every agent product reads; a repository and its remote differ from one organization to the next, and the pack is the organization's to change.
Rejected: a sentence in the instructions a person's agent reads in every folder, carried by every session whatever it is about; a desk bound to a project, the wrong one for all but one checkout under it; a command that makes the repository and the remote, which would have to know every git host and to ask;
one template for both kinds, since an agent account's says that nobody is at its terminal and names its manager and its store.
Spec: [cli/serve-and-desk.md](../specs/cli/serve-and-desk.md), "A desk of one's own"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0121, ADR-0122: A desk is given its structure and nothing to fill, and grows by what its member asks

The structure is the one thing every desk is given: `AGENTS.md` and three places, each there once it is used, for what the member keeps, their pages and their projects' checkouts.
Nothing written into a desk names a kind of thing to keep, the shell of its pages is one empty page, and `AGENTS.md` comes to say what the desk keeps and shows, a line each.
The organization's console says little of a desk, one block of its Agents page to say to an agent, which ends in `console desk`; what follows is the command's to say, in order, and the shaping is taught by `keeping-a-desk`, a skill the command ships.
The package has a form for collections, sets of things made with their uses and figures, with a check and a ready page, taken only where a member asks for exactly them.
Why: what is handed to everyone reads as what the thing is for, and an agent begun in a desk that holds a form fills it in; a person works through an agent, not at a terminal.
Rejected: a flag on `console desk` for each shape, a conversation with the member and not an argument; a list of kinds in `AGENTS.md` that says none yet, which sets an expectation; taking the form and the page out of the package, since a member may want them; naming the setup skill on the Agents page, since the organization's pack may hold another and the command says how it is found.
Spec: [cli/serve-and-desk.md](../specs/cli/serve-and-desk.md), "A desk of one's own"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk"; [packages/console/README.md](../../packages/console/README.md), "A desk's pages".

## ADR-0117: A desk keeps what its member made as files an agent writes, which its pages read

What a desk keeps lives under `records/` as plain files: JSON an agent writes with its file tools and the files themselves, of any kind and size, with nothing generated or built and no command that writes a record.
The one form the package has ready, collections (ADR-0122), is a contract it keeps: its schemas, the page of `keeping-a-desk` that says it, the check and the serving change together.
`console serve --records` serves the files to the desk's pages, on the loopback alone and read at each request.
Work in a desk is its member's own, on no board unless they put it there, and keeping something of the board there is neither asked nor forbidden.
Why: the board holds the work to do and the record of doing it, a task at a time, while what was made is of many kinds, outlives its task and is the member's own; an agent writes a record as it writes any file, and git shows what changed.
Rejected: records on the board, since what was made is not a project's and a repository of one's own needs no permission model; a command that writes a record, which needs a flag for every field and freezes a format an agent writes well from one page; an SVG served as a document of the pages' origin, where a script in it would act with the member's standing;
a database or a generated site in the desk, which needs a build to read a file; large media kept elsewhere and linked, since git LFS holds it.
Spec: [records.md](../specs/records.md), "The files", "The check" and "Serving"; [runner/the-desk.md](../specs/runner/the-desk.md), "The desk".

## ADR-0116: A desk's pages are a console of the member's own, which reads the board as it is looked at

A desk's pages are a console of the member's own (ADR-0014) with the pages they add: built in the desk from the package's composition and served from their machine by `console serve`, which carries the API to the organization's console with the token the command keeps, so that no page sees it.
The package ships the shell, which names no console, no project and no token, and a ready page, mounted only where a member asks for it (ADR-0122).
What the ready page shows of the board it reads when it is looked at, as the member, through the routes every client has, its figures and its archive within a bound for each visit (`DESK_PROJECTS`, `DESK_TASKS`, `DESK_RUNS`) and saying where there was more; it keeps no copy, and is built from the console's parts alone.
Why: such pages need nothing of the deployment and show nothing the member may not see, since they ask as the member and the console decides on every request.
Rejected: a snapshot of the member's work written into the desk for the page to read, a second record of the board that is stale once written, and the organization's work in a repository of one member;
the views as pages of the organization's console, a decision for everyone where this is one member's own; the newest runs of a project with the member's kept on the page, which loses theirs in a busy project, however far it reads on.
Spec: [packages/console/README.md](../../packages/console/README.md), "A desk's pages"; [cli/serve-and-desk.md](../specs/cli/serve-and-desk.md), "A console of one's own".
