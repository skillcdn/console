# Erasing a member

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `POST /api/v1/people/<id>/erase`

Erases a member who was taken out, for good ([ADR-0352](../../adr/workspace.md)), and answers `{ "person", "erasedAt", "monthsAway" }`: the member as they are read from now on, when they were erased, and the months of an agent account's records that were not reached.
It reads no body.
For an administrator, signed in or through their agent's token, a person or an agent account alike ([ADR-0180](../../adr/agent-accounts.md)).
Nobody erases themselves, and an agent account erases neither whoever is above it in the reporting line nor an administrator, who supervise it (`auth.forbidden`); a member who is no administrator is answered `auth.forbidden` too.
A member who is in is refused (`person.still_in`, 409): they are taken out first, `PATCH /api/v1/people/<id>` with `status: "deactivated"`, which is where the workspace keeps a person who administers (`person.last_admin`), and one the organization let in once the organization took them out.
An id nobody has is `person.not_found`.
Asked again of a member erased already, it writes nothing, answers the same, and finishes the records an earlier call left: nothing else brings the call back, since nobody finds an erased member by a name.

## What goes and what stays

What goes is everything that says who the member was.

- Of the row: `name`, `avatar`, `email`, `title`, `handle`, the provider's id of the account, the language, the manager, the settings of their notifications and their home, and when they last signed in.
  `login` becomes `removed member`, `role` becomes `member`, and the row says `erased: true`.
- What was theirs alone: sessions, tokens, requests to connect, notifications to them and about them, what they followed, their places in projects and teams, the accounts at a messenger said to be theirs, what they began connecting, their grants and notices of plugins, and the listing they came in on.
- Of an agent account besides: its secrets with their offers and the record of who read them, its signals and wakes, what it listens to, its machines, its invitation, and its sessions with their transcript, turns and files.
- Where they connected the Workspace's directory, the grant is dropped and the board told `workspace.directory_changed`; the grant is not revoked at Google.
- Where they kept the organization's skills, nobody does.

What stays is what they wrote and did: tasks, comments, reports, runs, decisions and answers, pages and their versions, files, goals and notes on skills, each under the same `id`, which is the anchor.
A member who reported to them still names the anchor as their manager, as with a manager who is out.

- A text that names them stays as written: a comment's words, a task's, a page's.
  The console removes no comment and searches no text for a name; the mention kept beside a comment, by id, is taken away, so that the name in the text is a word and no link.
- The feed is rewritten where an event named them by the login they had at the erasure, as `login`, `manager` or one of `deciders`: it says `removed member` there, and a `handle` or a messenger's `account` beside it is taken out.
  An event written under a login they had before the provider renamed them is not found.
- Pictures they sent with a message to an agent account stay in the store, named by no row.
- `monthsAway` names the months of the account's records whose tables are no longer in the database: of those the session's row alone is removed, and whoever keeps the months removes the rest.
  A month detached and still in the database is reached.
- An erased agent account's handle stays taken ([ADR-0353](../../adr/workspace.md)): `POST /api/v1/agents` with it answers `agent.handle_taken`.
  A person's login is free: the same account signing in again is a new member with a new `id`, let in by whatever lets anyone in, a domain, an organization or a new listing, and nothing says they were taken out before.

The erasure writes `person.erased` with `personId`, the anchor's id, and nothing else of the member; the actor is who erased.

## What the reads answer afterwards

An erased member is in no list of `GET /api/v1/people` and found by no `?login=`, no handle and no search.
Wherever something they wrote names its author, owner, worker, reviewer or decider, the person is answered with `erased: true`, `login: "removed member"` and no name: a page shows its reader's words for a removed member there, and the command the login as it is.
Their work (`GET /api/v1/people/<id>/work`) and an agent account's page and routes answer as for an id or a handle nobody has.
A plugin that holds `events:console` is told `console:person.erased` ([Events, hooks and jobs](../plugins/events-hooks-and-jobs.md)).

## `POST /api/v1/outsiders/erase`

Removes what the console keeps of someone outside the workspace who wrote to its agent accounts at a messenger ([ADR-0354](../../adr/messenger.md)), and answers `{ "words", "counts", "signals", "events" }`: counts, and never the account.
Such a person has no account here and no row to be erased as; what there is of them is found by the id their messenger gives their account, as a wake names who wrote.
It reads `{ "source", "writer" }`: the wake source they wrote through, by its name in `runner.json`, and that id, eight characters or more with a digit among them, so that no word is searched for (`request.invalid` otherwise).
The id is in the body and in no path, and the console logs counts alone.
For an administrator, signed in or through their agent's token, a person or an agent account alike.
An account the console knows a member by is refused (`outsider.is_member`, 409): a member is erased as a member.
An agent account that administers is refused where a wake or an event to remove is of its own record (`auth.forbidden`): what was written to it stays for whoever supervises it, and another administrator removes it.
Asked again, or of an account nothing is kept of, it answers zeros.

What goes, of every agent account of the workspace:

- `words`: the account's word of the writer ([An agent account's runner and its signals](agent-runner.md)), after which its runner reads its words again.
- `counts`: their id among who wrote most in the day's counts the account's runner last said of that source.
  A machine counts by the id until its day turns, so each runner's row keeps a digest that stands for them for two days, and what a runner says meanwhile is kept without them.
- `signals`: what each wake of that source that names them carried.
  The wake stays on the account's record under its number, with one line of the console's in place of its text; whatever else it carried goes with it, another writer's words handed over beside theirs, or a member's message it was read with.
- `events`: each event of a transcript that names them, in its text or its facts, sealed as an administrator seals one, by whoever asked, with a reason that names nobody:
  the wake as the agent was handed it, and what the agent read, said and did that names them, with its pictures.
  A text too long for the database is kept there by its beginning; in a session where something names them, every such text is read through.

What stays:

- What a member wrote, where it names the account too: what a member told the agent account, a wake of the board's or of the account's own, a task, a comment, a page.
- A wake of another wake source, and whatever names an account whose id only begins or ends as theirs does: an id is found whole.
- What an agent said that does not name them, an answer in its own words say.
- A long text that names them past its beginning in a session where nothing else does, and a month of the transcript that is put away, which whoever keeps the months removes.
- What is not the console's to reach: the runner's own counts by writer on the agent's machine, what it gathered of them and has not handed over yet, which then arrives as new, the product's own record of the conversation, a file the agent saved, and what the messenger and the model's provider hold.

Nothing is written to the feed, which would keep the id again; what they write afterwards is taken as anyone's is.
