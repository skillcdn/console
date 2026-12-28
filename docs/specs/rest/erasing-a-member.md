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
