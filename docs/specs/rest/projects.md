# A project

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/projects`

`{ "items": [project, ...] }`: the projects the asker may see, by name.
A project carries its `key` (what paths and the command say; lowercase letters, digits and hyphens, and not `new`, the one word the pages keep under `/projects/`, [ADR-0010](../../adr/pages.md); immutable), `name`, `description`, `visibility` (`workspace`: everyone of the workspace is a member; `private`:
only those listed), `skillsAddress` (canonical, or `null` for the organization's), `packToken` (`{ setAt }` while the project holds a token for a private pack, never the token itself, or `null`, [ADR-0028](../../adr/pack.md)), its mark, `color` (one of `COLOR_NAMES`,
or `null`) and `symbol` (up to `MAX_PROJECT_SYMBOL_LENGTH` characters with no whitespace, or `null`; where either is `null` the pages choose one from the key and the name, `projectColorOf` and `projectSymbolOf`, so that projects are told apart either way), `glyph` (the name of an icon of the console's pack, shown on the colour in the symbol's place, or `null`;
left out by a console older than it, and a name the reader's pack lacks is read as none: `projectGlyphOf`; [ADR-0142](../../adr/look.md)), `icon` (the project's own image for its mark, shown in place of the symbol and of the icon: its `sha256` and its `contentType`, one of `PROJECT_ICON_TYPES`;
or `null`), `role` (what the asker is in it: `owner`, who configures it, or `member`, who works in it), `openDecisions` (the decisions waiting in it) and `openRuns` (the runs open in it:
begun and not ended, which says nothing of whether an agent is still at them, [ADR-0020](../../adr/runs-and-reviews.md)), `createdAt` and `updatedAt`.
A workspace administrator sees every project, as its owner; a member sees those open to the workspace, as a member, and those they are listed in, as what they are listed.

Those in use.
With `?archived=true`, the archived ones the asker may see, alone ([ADR-0193](../../adr/workspace.md)); anything but `true` or `false` there is `request.invalid`.
A project carries `archivedAt`, when it was archived, or `null` while it is in use.

## `POST /api/v1/projects`

Takes `key` and `name`, and optionally `description`, `visibility` (default `private`), `skillsAddress` (checked as the standard spells one, kept canonical; `project.invalid_address`), `color`, `symbol` and `glyph` (a name of the console's own pack, `ICON_NAMES`, and nothing else: `request.invalid`).
For an administrator, signed in or through their agent with their token ([ADR-0045](../../adr/workspace.md)); they become the project's owner, and list another as owner from there.
A member is refused with `auth.forbidden`.
Answers `201` with the project and writes a `project.created` event in it, with `key` and `name`.
A key taken is `project.key_taken`.

## `GET /api/v1/projects/<key>` and `PATCH /api/v1/projects/<key>`

The project, as the asker sees it.
A patch, for an owner, signed in or with a token, takes any of `name`, `description`, `visibility`, `skillsAddress` (`null` for the organization's), `color`, `symbol` and `glyph` (`null` for none), and writes a `project.updated` event naming the `fields`; what is already so writes nothing.
The form of a project's settings reads the project within the save and sends what was changed on the form and is not so already, or nothing where that is nothing: two owners who have it open at once undo nothing of each other's.
The key does not change.
A `skillsAddress` that has the project read its pack from another repository (another host, owner or name, the organization's address counting where the project names none;
another ref or path of the same one does not) lets go of the project's pack token and of a connection begun for it ([The pack of skills](pack.md#put-apiv1projectskeypack-token-and-delete-pack-token)), so that no token is sent for a repository it was not given for; the event names `packToken` too where there was one.

## `POST /api/v1/projects/<key>/archive` and `POST /api/v1/projects/<key>/restore`

Archive a project nobody uses, and restore it ([ADR-0193](../../adr/workspace.md)): nothing is deleted.
For an administrator, a person or an agent account, signed in or through their agent with their token; anyone else is refused with `auth.forbidden`, an owner of the project among them, since which projects a workspace has is an administrator's to shape ([ADR-0045](../../adr/workspace.md)).
Each answers the project, with `archivedAt`, and writes a `project.updated` event in the project's own feed whose `fields` are `archived` and whose `archived` says which of the two it was; what stands so already is answered as it is and writes nothing.

An archived project:

- **is out of what is read across projects**: `GET /api/v1/projects`, which lists it under `archived=true` alone; `GET /api/v1/work` and `GET /api/v1/people/<id>/work`; `GET /api/v1/decisions` and the count of those waiting in `GET /api/v1/me`;
  `GET /api/v1/notifications`, whose list and count leave its notifications out until it is restored; the projects a member's notification settings name; a briefing of an agent account; and what a plugin lists as the projects.
- **tells nobody of anything**: what happened in it makes no notification and wakes no agent account, what was written a moment before it was archived included.
- **is read as before by whoever could see it**, by its key: the project itself, its tasks, decisions, documents, goals, runs, members, files, rules and feed, and a decision of it by its id.
  Archiving opens it to nobody.
- **takes no change**: every route under `/api/v1/projects/<key>` that changes something answers `409` `project.archived`, for an owner and an administrator as for anyone, and so does `POST /api/v1/decisions/<id>/answer` for a decision of it.
  The board refuses the same where it is told of a change, so a write that comes another way, a plugin's among them, is refused too, and a change under way in the moment the project is archived waits for the archiving and is refused.
  The one change it takes is its restoring.
  What is said of a plugin whose board the project is, that it was configured, upgraded, said to fail or disabled, is kept as before: it is a record of the workspace's install and no change of the project.
  What the console does of its own accord, with nobody acting, goes on: a run it does not hear from is ended ([ADR-0041](../../adr/runs-and-reviews.md)), and a task done or dropped is put away by its days ([ADR-0029](../../adr/board.md)).
- **keeps its key**, which no other project and no team is given (`project.key_taken`, `team.key_taken`), and counts among the projects a workspace may hold.

Restored, it is as it was left.

## `GET /api/v1/projects/<key>/glance`

What the project's tile at a glance shows on the front page ([ADR-0105](../../adr/pages.md)), in one answer read at one moment, so that its figures and its rows agree ([ADR-0107](../../adr/pages.md)); for whoever may see the project.
`{ "taskCounts", "openDecisions", "inProgress": { "items", "total" }, "inReview": { "items", "total" }, "goals": { "items", "total" } }`: `taskCounts` is the tasks of its board by state, `idea`, `ready`, `in_progress`, `in_review`, `done` and `dropped`, those put away left out; `openDecisions` the decisions waiting in it.
`inProgress` and `inReview` are its tasks in those states, the sooner due first, those due on no day after them and the newer first within a day, each as `id`, `number`, `title`, `state`, `dueOn` and `workers` and nothing else of a task;
`goals` its goals ahead, the active before the planned and the sooner due first as the roadmap lists them, each as `id`, `title`, `state`, `dueOn` and `taskCounts`.
A list carries 20 rows at most, ordered and cut by the console, and `total` says how many there are in all.

## `POST /api/v1/projects/<key>/icon`, `DELETE .../icon` and `GET .../icon`

The project's own image for its mark, in place of the symbol on the colour.
`POST`, for an owner, takes a form with a part called `file`: a PNG, a JPEG, a GIF or a WebP of at most `MAX_PROJECT_ICON_BYTES`, known by its first bytes and never by what the form says of it (`project.invalid_icon`;
`request.too_large`), and kept as a picture handed in is, without what is written in it beside the image (`file.unreadable_picture`; [ADR-0263](../../adr/documents-and-files.md)).
The bytes are kept by their hash, the project is answered with its `icon`, and the board hears `project.updated` with `fields: ["icon"]`; the same image again writes nothing.
`DELETE` takes the image away and answers the project.
`GET`, for whoever may see the project, answers the bytes with their type, the hash as `ETag` and `Cache-Control: private, max-age=86400, immutable`, since the address the pages read it at carries the hash, or `304` to a matching `If-None-Match`; a project without an image is `project.no_icon`.
The pages read it at `projectIconPath(key, icon)`, which carries the hash as a version.

## `GET /api/v1/projects/<key>/members` and `POST /api/v1/projects/<key>/members`

`{ "items": [member, ...] }`: the members of the project, by login, each a `person`, their `role` in it (`owner`, `member`), `addedAt` and `listed` ([ADR-0035](../../adr/workspace.md)).
In a private project, those listed.
In a project open to the workspace everyone active of it is a member, so the list is everyone: an owner where a listing says so or the person is an administrator, a member otherwise; `listed` says whether a listing holds them, and `addedAt` is the listing's day or, for a member without one, the later of the project's making and their joining.
An administrator is an owner of every project, listed or not.
`POST`, for an owner, takes `personId` (a person of the workspace; `member.invalid_person`) and optionally `role` (default `member`), answers `201` with the member and writes `project.member_added` with `login`, `role` and `memberId`, the member's id, whom the board then tells of it ([Events and notifications](events-and-notifications.md), `added`).
A person listed already is `member.exists`; in a project open to the workspace everyone is a member already, so a `role` of `member` is `member.open_project` and only an owner is listed.

## `PATCH /api/v1/projects/<key>/members/<person id>` and `DELETE .../members/<person id>`

For an owner, signed in or with a token.
The patch takes `role` and writes `project.member_changed`; in a private project the person must be listed (`member.not_found`).
Both lines say `memberId` beside `login`, as the line of an addition does: a login is the provider's to give to another account, and the id says whose line it is.
In a project open to the workspace anyone active of it may be made an `owner`, which lists them, and an owner made a `member` again loses the listing and stays the member everyone is, answered with `listed: false`; an administrator owns every project whatever is asked, and nothing is written for them.
The removal takes a listing away, answers `204` and writes `project.member_removed`; a person not listed is `member.not_found`, and in a project open to the workspace the person stays a member.
A project may be left without an owner listed; the administrators own it then.
