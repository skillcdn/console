# People and teams

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/me`

`{ "workspace": { "name", "tokenDaysAtMost", "skills": { "source", "address", "packToken", "keeperId", "roundAt" }, "peopleVisibility", "weekStart", "timeZone", "language" },
"person": ... | null, "agent": "..." | null, "session": { "kind", "name" } | null, "language": "..." | null, "signIn": [{ "key", "label", "admits": { "organization", "domains" } }, ...], "console": { "version", "clientRange" }, "decisions": { "waiting" } | null, "notifications": { "unread" } | null }`:
what the board is called, the most days a token may be good for here (or `null` where a person chooses), where the organization's skills come from (`source`, the origin of the SkillCDN deployment they are read through, and `address`, the organization's, canonical, which a project without one of its own reads, or `null`;
and `packToken`, when the SkillCDN token the organization's pack is read with was set, `{ setAt }`, or `null`;
`keeperId`, the id of the member who keeps the organization's skills, or `null` for nobody, left out for a member who may not see them, as the notes name them, and `roundAt`, the hour of their round as `HH:MM`, or `null` for none, [ADR-0178](../../adr/skills.md)), who sees whom on the People page (`peopleVisibility`:
`everyone`, or `shared_projects`, where a member sees only the people they share a project with and an administrator everyone; [ADR-0035](../../adr/workspace.md)), the day the calendars begin a week on, this week is counted by and an agent account is briefed on its week (`weekStart`:
`monday`, `sunday`, or `auto`, as the device has it that reads, and the briefing on Monday; [ADR-0039](../../adr/board.md)) and the workspace's time zone (`timeZone`:
an IANA name, in which the command prints moments, or `null` for none; `language`:
the workspace's language, the tag of one the console speaks, for whoever has none of their own, the pages after the browser's languages and the plugins' calls ([ADR-0081](../../adr/pages.md)), or `null` for none, English then), who the session cookie or the token says is asking (`id`, `login`, `name` or `null`, `avatar` or `null`, `role`), with what (`agent`:
the name of the token when a token asks, as its person called it, so that a console of a person's own knows it holds one and offers nothing a token cannot do; `null` on a session), the language the person reads in (`language`, a tag:
the one they chose, else the one the pages first saw them in, [ADR-0065](../../adr/pages.md); `null` until then), their own front page (`home`, [ADR-0061](../../adr/pages.md):
`{ hidden, layouts }` as [`PATCH /api/v1/me`](#patch-apiv1me) takes it, or `null` while they have arranged nothing),
whether they closed the line on connecting an agent that stands over a board (`agentLineClosed`, [ADR-0348](../../adr/pages.md); left out for nobody), and the identity providers people sign in through (`gh`, `google`, each with the label of its button and, in `admits`, who gets in through it:
the organization at the git host whose members are in, or `null`, and the Workspace domains whose accounts are, which a sign-in page says under the button), none where nobody can;
and the console's own version with the range of command versions it takes (`console`, [ADR-0025](../../adr/cli.md)), for a console built on the package to compare itself with;
and how many decisions wait for the person's answer across the projects they may see (`decisions.waiting`, [ADR-0042](../../adr/decisions-and-notifications.md); `null` for nobody), which the pages say beside My decisions and keep current with the list on that page, as they keep everything they show ([architecture/package.md](../../architecture/package.md), [ADR-0304](../../adr/live-pages.md)).
In a deployment that holds several workspaces, `workspacesUrl` is the page of its front door where somebody finds the others they are in ([ADR-0368](../../adr/workspaces.md)); a console installed by itself leaves it out.
`erasesAtOnce` is `true` for whoever may have a member erased without the seven days ([Erasing a member](erasing-a-member.md)), and left out for everyone else.
Nobody is an answer, not an error; the pages ask this once to decide what to show, and the command once, at `login`, to see that the console knows the token.
Nobody is told what the pages show to nobody and no more: of the workspace its `name`, its `language` and what it says to whoever is not in, with `tokenDaysAtMost` as `null` and `skills` as `{ "source": "", "address": null }`, the two keys every answer has, saying nothing;
its short name, its domain, its services, who sees whom, the week's first day, the time zone and where the skills are read are its members' to read, and are left out; then the ways in and the console's version.
What the workspace says to whoever is not in is `signInNote`, `signInLink`, `contact` and `policyLink`, each `null` for none, answered to every member too ([The workspace](workspace.md#patch-apiv1workspace), [ADR-0346](../../adr/pages.md)).
A token the console knows whose person is out is refused here as on every route, `auth.deactivated` or `auth.not_admitted`, so that the agent learns why ([ADR-0044](../../adr/sign-in.md)).

## `PATCH /api/v1/me`

Keeps the language the person reads in ([ADR-0012](../../adr/pages.md), [ADR-0065](../../adr/pages.md)):
`{ "language": "ko" }`, a language tag as a browser sends one, sent by the menu of the pages and by the pages themselves the first time they see a person who has none, where the browser asks for a language they speak; `null` leaves none, which the pages fill again; and their front page ([ADR-0061](../../adr/pages.md)):
`{ "home": { "hidden": [<tile>, ...], "layouts": { "8": [{ "tile", "x", "y", "size" }, ...], ... } } }`, the tiles taken off and what they arranged at each width of 12, 8, 6 or 4 columns, up to `MAX_HOME_TILES` in each, a tile being `project:<id>` or `widget:<plugin>:<widget>`, `x` from 0 to 11, `size` one of `icon`, `small`, `medium`, `large`, `wide`, `full`, or `null` for nothing kept;
and whether they closed the line that tells whoever has no agent, over every board, how to connect one ([ADR-0348](../../adr/pages.md)): `{ "agentLineClosed": true }`, sent by the button that closes it, and `false` has it stand again;
one of these or several, `request.invalid` with none.
Answers what `GET` answers.
From the console's own pages, or with a token: a console of a person's own keeps the choice on the person too.
The server reads no `accept-language`: the pages alone first say a person's language.

## `GET /api/v1/people?login=`

`{ "items": [person, ...], "listed": [listing, ...] }`: the people the asker may see, those in first and by login, and the logins an administrator let in that nobody has signed in with yet ([ADR-0022](../../adr/workspace.md)).
Who sees whom is the workspace's setting, decided by the one policy of the server on every request ([ADR-0035](../../adr/workspace.md)): with `everyone`, everyone who has signed in;
with `shared_projects`, a member sees the active people who are in a project they are in, themselves, the administrators, and their own reporting line, whom they report to and whoever is below them, whatever the projects say ([ADR-0084](../../adr/agent-accounts.md)), while an administrator sees everyone whatever the setting;
a project open to the workspace has everyone in it, so a member of one sees everyone.
The logins let in (`listed`) and the organization's reading (`organization`) go only to whom the policy shows everyone, `[]` and `null` otherwise.
With `login`, one person by their exact login, compared without regard to case, or one agent account by its handle, written with its `@` (`?login=@mira`, [ADR-0084](../../adr/agent-accounts.md)), or none:
whom the asker sees is in `items`, whole. An owner of a project who asks for someone active of the workspace that no rule shows them is answered `items` empty and, beside it, `found`:
`{ id, login, name, avatar, kind, handle, avatarParts }`, what a list calls a member and draws them by and what putting them in the project takes, and never their role, status, source, title, language, manager or teams, so that a narrowed workspace keeps to its narrowing.
Anyone else is answered nobody.
`listed` is `[]` and `organization` `null` with `login`; an empty or overlong login is `request.invalid`.
A person carries their `role` in the workspace (`admin`, who configures it, or `member`, who works in the projects they are in), their `status` (`active`, or `deactivated`: kept with everything they did, refused on every request, and offered to no picker), their `source` (what let them in at their last sign-in: `organization`, the git host's organization the deployment names;
`domain`, the Workspace domain it names; or `listed`, an administrator's listing), `deactivatedAt` (or `null`) and `managerId`, the id of the person they report to, the reporting line of the directory an administrator keeps, or `null` for nobody:
what a plugin that reads people takes as the default where it needs someone's manager, the approver of their leave, say, in place of a line of its own.
A person also carries `language`, the language they read in: the one they chose, else the one the pages first saw them in, or `null` until then: what a plugin or an agent writes for them in ([ADR-0065](../../adr/pages.md)).
To an administrator, and to each person for themselves, a person carries `email`, their work email, lowercase, or `null` until known ([ADR-0069](../../adr/workspace.md)):
the address they sign in with at Google, kept at every sign-in, else what an administrator wrote; everyone else reads a person without it, here and wherever a person is named.
A listing carries its `id`, the `host` (`gh`, `google`), the `login` as the administrator spelled it, and `createdAt`.
`organization` is the organization at the git host whose members are in, where the deployment names one (`host`, `name`, and `syncedAt`, when the worker last read it whole, or `null` until it has), or `null`.
What a picker of workers and of members is made of, the active people.
A token reads it as its person does: what the command's `--worker`, `member` and `person` take a login from, through `login`.

## `PATCH /api/v1/people/<id>`

Takes `role`, `status`, `managerId`, `email`, `title`, one or more, and answers the person, with their `email`.
For an administrator, signed in or through their agent's token ([ADR-0021](../../adr/sign-in.md)).
`title` says what the member does, in a line up to `MAX_PERSON_TITLE_LENGTH`, or `null` for none ([ADR-0084](../../adr/agent-accounts.md)): every member's, a person's as an agent account's;
a patch that names a title alone is taken from a supervisor of an agent account too, an administrator or whoever is above it in the reporting line, who is answered the person without an `email`.
It writes `person.updated` with `login`, `fields: ["title"]`, and the `handle` of an agent account.
The board keeps at least one administrator in who has signed in, a person or an agent account alike (`person.last_admin`, [ADR-0180](../../adr/agent-accounts.md)): the role of the last one is not taken away, and they are not taken out.
One who is named and never signed in is no other, and the refusal names them as `waiting`, by handle or login, five at most; an account that signs in nowhere itself counts from its first run at the console, or the first that is asked at an environment made for it, and goes on counting when that ends.
Taking someone back in where the workspace holds as many of their kind as its deployment lets it is `workspace.too_many_people` or `workspace.too_many_agents` (`409`, [ADR-0365](../../adr/workspaces.md)); nothing else of the patch is refused by a bound.
A change of role writes `person.role_changed` with `login` and `role`.
`role: "member"` also takes back a grant of the operator's that waits for the member's first sign-in ([ADR-0244](../../adr/workspace.md)), which would make them an administrator again.
`managerId` names whom the person reports to: another active person of the workspace who does not report to them, directly or through others, so that the line never loops, or `null` for nobody (`person.invalid_manager` otherwise);
it writes `person.manager_changed` with `login` and `manager`, the manager's login or `null`, which reaches the hooks of a plugin that reads the directory as every people event does ([specs/plugins/capabilities.md](../plugins/capabilities.md)).
`email` writes the person's work email, lowercase and one per workspace (`person.email_taken`), or `null` for none ([ADR-0069](../../adr/workspace.md));
it writes `person.email_changed` with `login` and `set`, whether an address is set now, and never the address, so that the feed tells nobody what only an administrator, the person and a plugin with `people:read:email` read.
A person who signs in at Google has theirs from the sign-in, written again at each:
the address Google vouches for is theirs over an administrator's word, and whoever else of the workspace held it gives it up, their `email` becoming `null`, whether an administrator wrote it on them or they are the person of an account Google has since made again under another id, so that the sign-in never fails on it.
Each address a sign-in changes, the other person's and the signing-in person's own, writes `person.email_changed` the same way, by nobody; a person's first sign-in writes `person.joined` alone.
A sign-in at which the provider calls the person something else than before writes `person.updated`, by nobody, with the `login` they have now and the `fields` that changed, among `login`, `name` and `avatar`.
A name the provider holds is kept without the characters that hide ([Conventions](../rest.md#conventions)), and where nothing is left of it the person has none, as where the provider names none.
`status: "deactivated"` takes the person out: refused on every request from the next one, their agents' tokens with them, listed nowhere and offered to no picker, kept with everything they did; the listing they came in on goes with it, so that signing in again admits nobody.
An administrator takes themselves out the same way, where another member administers; what else the patch says is written first.
`status: "active"` takes them back in, and lists them again where a listing let them in: everything that was theirs is as it was, an agent account's secrets, messages and desk too, and an erasure that waited is called off.
Each writes `person.deactivated` or `person.reactivated` with `login`; what is already so writes nothing.
A member who is out is erased with `POST /api/v1/people/<id>/erase`, seven days after it was asked for ([Erasing a member](erasing-a-member.md)): meanwhile an administrator reads the day as their `eraseAt`, which is left out otherwise.
A person the organization let in is neither while the deployment names that organization (`person.of_organization`): the organization says, on the schedule the worker reads it on.
Once the deployment names it no longer, an administrator takes them out as anyone else.

## `POST /api/v1/listings` and `DELETE /api/v1/listings/<id>`

Who may sign in, by login ([ADR-0022](../../adr/workspace.md)): for an administrator, signed in or through their agent's token.
`POST` takes `host` (one the deployment signs people in through; `listing.unknown_host` otherwise) and `login` (a login at the git host, or an address at Google, as the host spells one; trimmed, compared without regard to case), answers `201` with the listing, and writes `person.listed` with `login`.
Whoever signs in with that account at that host is a person from then on, and the listing is theirs: bound to the account, so that a rename changes nothing and no other account can take the login.
A login listed already, or one an active person signs in as, is `listing.exists`; a deactivated person's login may be listed, and they are back in, as listed, when they next sign in.
Where they waited to be erased, that is called off by it ([Erasing a member](erasing-a-member.md)), and the answer carries `erasureCalledOff: true`, which is left out otherwise.
`DELETE` takes a listing away that nobody has signed in with yet, answers `204` and writes `person.unlisted`; one somebody signed in with is `listing.not_found`, since it goes with the person's deactivation.

## `GET /api/v1/people/<id>/work`

`{ "tasks": [{ "project", "task" }, ...], "closed": [{ "project", "task" }, ...], "reviews": [{ "project", "task" }, ...], "runs": [<run>, ...] }`: what is on another person's plate, for whoever oversees them: an administrator, or an owner of a project the person is in (everyone of the workspace is in a project open to it; a private one holds those listed), signed in or through their agent.
The open tasks the person is at work on, the sooner due first and those with no day last, and as `closed` those of them done or dropped and not yet put away;
and as `reviews` the tasks that are up for the person's verdict ([ADR-0253](../../adr/runs-and-reviews.md)), as the asker's own plate has them, so that whoever oversees a member sees what waits on them;
all within the projects the asker may see and no other, each with its project; the decisions are left out, since they wait for anyone.
`runs` says who is at work on the tasks answered, as the asker's own plate has it.
`auth.forbidden` for anyone else; `person.not_found` for an id that is nobody's.
`?brief=true` leaves the tasks' bodies out, as it does on the asker's own plate, and carries `reviewing` as that plate does.

## `GET /api/v1/teams`

`{ "items": [team, ...] }`: the teams of the workspace ([ADR-0073](../../adr/workspace.md)), by name, each `{ "id", "key", "name", "memberIds", "createdAt" }`, `memberIds` being the members the asker may see, under the same policy as the people.
A team is a key, a name and its members, a person in any number of them: a unit to call people by, and to grant a plugin's role to; no head, no team above a team.
The key ([ADR-0074](../../adr/workspace.md)) is what the team is called by, in these paths, in a grant and to a plugin: a project key's shape (lowercase letters, digits and hyphens, at most `MAX_TEAM_KEY_LENGTH`, not `new`), one among the teams' keys and the projects' keys of the workspace, and it never changes.
The people listing names each person's teams by key, as `teams`.

## `POST /api/v1/teams`, `PATCH /api/v1/teams/<key>`, `DELETE /api/v1/teams/<key>`, `POST /api/v1/teams/<key>/members` and `DELETE /api/v1/teams/<key>/members/<person id>`

For an administrator, signed in or through their agent's token.
`POST` takes `{ "key", "name" }`: the key one that no team and no project of the workspace has (`team.key_taken`; a project is likewise refused a team's key, `project.key_taken`), the name one per workspace without regard to case (`team.name_taken`), up to `MAX_TEAMS` of them (`team.too_many`), and answers the team with `201`;
`PATCH` takes `{ "name" }` and renames it, the key staying; `DELETE` removes it with its memberships and the plugin roles granted to it, and answers `204`.
`POST .../members` takes `{ "personId" }`, an active person of the workspace (`team.invalid_member`), and answers the team; `DELETE .../members/<person id>` takes them out (`team.not_a_member` where they were not in) and answers the team.
Each writes an event of the workspace's own, with the team's `key` beside its name in `team`: `team.created`, `team.renamed` (`team` the name now, `name` the name before), `team.removed`, `team.member_added` and `team.member_removed` (with `login`).
A path whose key no team has is `team.not_found`.
