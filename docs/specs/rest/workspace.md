# The workspace

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `PATCH /api/v1/workspace`

The workspace's settings, which an administrator keeps on the Settings page ([ADR-0035](../../adr/workspace.md)), from the console's own pages or through their agent's token ([ADR-0021](../../adr/sign-in.md)):
`{ "peopleVisibility": "everyone" | "shared_projects", "weekStart": "auto" | "monday" | "sunday", "timeZone": "Asia/Seoul" | null, "language": "en" | "ko" | null }`, which of the settings to change, at least one, a time zone being a name the console knows and a language one it speaks (`request.invalid` otherwise, as for a patch that names nothing);
answers the `workspace` as `GET /api/v1/me` describes it, and writes `workspace.updated` with the `fields` that changed; what is already so writes nothing.
`auth.forbidden` for a member.
The setting holds from the next request on, for everyone: nothing of it is kept in memory.

The same route calls the workspace something else: `name`, `{ "from", "to" }`, the name whoever asks read and the one it gets, a line of up to `MAX_WORKSPACE_NAME_LENGTH` characters by the rule of the lines below.
Where it is called something else than `from` by then, it is `workspace.changed_meanwhile` (`409`) and nothing of the patch is kept, so that of two who name it at once the second is told; called `to` already, it is no change.
The name stands until whoever runs the console configures another than they last did (`WORKSPACE_NAME`).
In a deployment of several workspaces it is changed in the control database with it, where an operator changes it too, and the operators' record says that an administrator did, and not who ([ADR-0367](../../adr/workspaces.md)); the workspace's address is the operator's alone to change.
The name there is the one that stands: a `409` leaves the workspace called by it, for whoever reads it again.

The same route keeps what the workspace's agents work with ([ADR-0089, ADR-0324](../../adr/agent-accounts.md)): `handle`, the organization's short name, spelled as an agent account's handle is (`acme`);
`domain`, its mail and web domain in small letters (`acme.example`); `null` takes either away; and `services`: `identity` and `git`, each `{ "kind", ...parameters }` or `null` to take it away, and `messengers`, the workspace's messengers as a list of the same, written anew whole, up to `MAX_MESSENGERS` of them and a kind once; what is left out stays as it is.
`messenger`, one service or `null`, is the list of that one or of none, as a page left open sends it, or whatever else writes one messenger through the REST API; where both are sent the list is what is kept.
The form of the Settings page lays what was changed on it on the services as they stand, since the list and each service are written whole, and reads them within the save, since a page hears of another's change a moment late: two administrators who change them at once undo nothing of each other's.
Where the list has no room for a messenger one of them added, the form says that somebody else added one, and which, and sends nothing.
A messenger the other added stays and one the other took away stays away, as does a value the other set or took out within a service, and a value both changed is the last one's;
what one of them changed and the other took away is kept as the one who changed it sees it.
A kind the package knows takes its own parameters and is named for a role it may have: `github` for `identity` or `git`, with `organization` and `account`; `gitlab` for `git`, with `group` (a group as the host nests them, `acme/platform`), `host` (the domain of one an organization runs itself;
`gitlab.com` where it names none), `form` (`user`, a person's account, which is the one where it names none, or `service`, the account the host has for a machine, which signs in at no page and holds a token alone) and `account`; `google-workspace` for `identity`, with `account`;
for a messenger `slack`, with `workspace`, the address of the workspace there, and `discord`, with `server`, the server's id, of 17 to 19 digits and no greater than 2^63 − 1, past which no id is one of Discord's.
`account` is the template an agent's name there is put together from, of letters, digits, `.`, `_`, `-`, `@` and the places `{workspace}`, `{agent}` and `{domain}`; left out, the kind's own (`{agent}@{domain}` at a service of mailboxes, `{workspace}-{agent}` at a git host).
Any other kind is kept as it came, with up to `MAX_SERVICE_PARAMETERS` parameters, each a word and a line of up to `MAX_SERVICE_VALUE_LENGTH`; no secret belongs among them.
A service is answered as its kind takes it: a parameter kept while the kind was any word, which the kind the package knows since does not take or spells otherwise, is left out (`serviceAsKept` in the package), and is gone from what is kept at the next change of a service.
A service that does not read is `request.invalid`, and the message says which and why (`services.git: takes no org.`), naming a parameter at most; of the list it says which of them (`services.messengers: the second is no messenger service.`), or that a kind is named twice (`services.messengers: names slack twice.`).
The link of an invitation to a Discord server is refused as what it is, since it does not say which server it is for.
The service named for `identity` is one the deployment signs people in through, since an agent account signs in to the console with it (`workspace.identity_unavailable`).
The workspace answers them, `handle` and `domain` `null` for none and `services` with the roles that are named, on `GET /api/v1/me` for every member, and leaves the three out for nobody signed in, who is told the board's name, its language, the ways in and the four lines written for whoever is not in (below; ADR-0346, ADR-0347), and not what its accounts are named from;
`workspace.updated` says which changed, a service by its role (`services.git`), and the list of messengers as `services.messenger`.
`services.messengers` is always answered, in the order it was written and empty for none, and its first stands beside it as `services.messenger`: for whoever reads one, and for every reader of the package, which reads them through `messengersOf` and so reads a list with no `messenger` beside it as none.
It reads the two by the rule the console reads its own row by: the list where its first reads as the `messenger` beside it, and otherwise the one `messenger` names, or none, which is what a console of before the list, gone back to, changed or took away.
The console derives nothing from them by itself: whoever makes an agent account puts its login together from them (`agentLoginOf` in the package), and the console takes it as any login.
A name the template gives that is taken at the service is not resolved by the console: whoever makes the account chooses another, with a number after it where they want one and no suffix that says what kind of account it is.

And who keeps the organization's skills ([ADR-0178](../../adr/skills.md)):
`packKeeperId`, the id of a member who is in, a person or an agent account, or `null` for nobody (`workspace.keeper_not_found` for an id that is no such member's); and `packRoundAt`, the hour of the keeper's round as `HH:MM`, in the workspace's time zone, or `null` for no round; `03:00` on a workspace where nobody said.
The keeper reads and closes every note on the pack ([The pack of skills](pack.md#the-notes-on-the-pack)), as an administrator does, and holds nothing else by it.
The workspace answers them as `skills.keeperId` and `skills.roundAt`, and `workspace.updated` names the field that changed.
At that hour the worker wakes a keeper that is an agent account for a round, and tells one who is a person by a notification, while a note is open ([the-boards-wakes.md](../runner/the-boards-wakes.md)).

And what the workspace says to whoever is not in ([ADR-0346, ADR-0347](../../adr/pages.md)):
`signInNote`, a line for whoever cannot sign in, and `signInLink`, the address it leads to, which the sign-in page shows under its ways in, or inside the refusal of an account that is in no listing;
`contact`, whom to ask about what the console keeps, in a line, and `policyLink`, the address of a policy of the installation's own, which the page of what the console keeps, `/kept`, shows under the console's own sentences.
A line is one line of up to `MAX_WORKSPACE_LINE_LENGTH` characters, kept trimmed, with at least one character in it a reader sees and none that hides:
none of the code points the package forbids in any text, and no character a reader does not see, a filler, a soft hyphen, a tag character, a mark that turns the writing, a joiner or a tab, but for a space between words, of any width, and a variation selector, a joiner and a break between two words where every line of words takes one ([rest.md](../rest.md)).
An emoji joined from several is not taken; a plain one is.
An address is one over `https` of up to `MAX_URL_LENGTH`: `https://`, two slashes and no more, then a host written in letters, digits, combining marks, hyphens and dots, with a port where it has one, then the rest.
Refused in it: a space, a backslash, a character a reader does not see, a user or a password before the host, which anyone would be shown, and in the host a `%` and every other sign or punctuation.
Letters of any script are taken, a letter that looks like a slash or like another letter among them: the rule tells no look-alike, and an administrator is the one who vouches for the address.
One that holds a name of a member who is erased is said to whoever erases them, to look at, until it is changed ([Erasing a member](erasing-a-member.md)).
`null` takes a line or an address away, and an empty text is refused (`request.invalid`); the settings' form and `console workspace public` send `null` for a blank.
Two functions of the package say what is taken and what the pages show (`outsideHref` and `publicWordsProblem` in `workspace-lines.ts`), which the schema of this request, the settings' form and `console workspace public` all ask, so that the three cannot differ and no address is kept that no page shows.
One that does not read is `request.invalid`, with a message that names the field, and nothing of the patch is kept.
The workspace answers the four, `null` for none, on `GET /api/v1/me` to anyone, nobody signed in among them, since they are written for whoever is not in.
They are data: the pages draw a line as text and an address as a link that opens apart, never as markup, and `workspace.updated` names the fields that changed and none of their words.

## `GET /api/v1/workspace/usage`

What the workspace holds as a whole against what it may ([ADR-0365](../../adr/workspaces.md)): for an administrator, a person or an agent account alike, signed in or with a token, and `auth.forbidden` for anyone else.
It answers `{ "items": [...] }`, one item a thing counted, in the order `projects`, `people`, `agentAccounts`, `storedBytes`, `plugins`:

| Field | Meaning |
|---|---|
| `bound` | What is counted, read as a word, since a later console may count something more |
| `used` | How much there is now: the projects, those put away among them; the people who are in; the agent accounts that are in; the bytes of the files it keeps, those of every project, those sent to an agent account with a message, the pictures of transcripts and the files of plugins; the plugins that are on |
| `limit` | The most the workspace may hold of it, or `null` where nothing bounds it |
| `near` | Whether what there is stands at four fifths of the bound or over; `false` where there is none |

`projects` carries the bound the package holds every console to; the others are bounded only where the deployment says ([deploy/README.md](../../../deploy/README.md#what-a-workspace-may-hold)).
At a bound, the request that would add one more is refused by a code of its own, `workspace.too_many_people`, `workspace.too_many_agents`, `workspace.too_many_bytes` or `workspace.too_many_plugins` ([the refusals](refusals.md)), and nothing else is.
A member deactivated and a plugin turned off make room; no project and no file of one is deleted, so there a wider bound is what makes room, and the pages and the command say so.
The worker writes `workspace.bound_near` once each time a bound comes near ([the feeds](events-and-notifications.md)), and every administrator has [a notice](notices.md) while it is.

## `GET /api/v1/workspace/directory`, `POST .../directory/read` and `DELETE .../directory`

How who is in is read ([ADR-0242](../../adr/workspace.md), [ADR-0243](../../adr/workspace.md)), for an administrator, signed in or through their agent's token:
`{ "organization": { "name", "readAt", "members", "failingSince", "failure" } | null, "google": { "domain", "connected", "account", "connectedAt", "connectedById", "readAt", "members", "failingSince", "failure" } | null }`.
`organization` is the organization at the git host the deployment names, `null` where it names none; `google` the Workspace's directory, `null` where no Workspace domain is named.
Where neither is, as in every workspace of a deployment that holds several, both are `null`, and `POST .../read` answers the same with nothing read.
`readAt` is when a reading last went through and `members` how many it listed in, `null` until one has.
`failingSince` is when every reading since began to fail, and `failure` why, a word of `DIRECTORY_FAILURES`, `null` while readings go through:

| `failure` | What happened |
|---|---|
| `unreachable` | the provider could not be reached |
| `refused` | it refused the credential, or the request for one |
| `revoked` | the grant was taken back, and only connecting again brings it back |
| `api_off` | the Admin SDK API is off in the project of the console's OAuth client |
| `not_admin` | the account that granted the reading may not read the users |
| `domain` | the domain is not one of that account's Workspace |
| `empty` | the directory listed nobody |
| `invalid` | it answered something else |
| `scope` | the grant does not hold the directory's permission, which the person left unticked |
| `denied` | of an attempt to connect: the person said no at Google |
| `no_refresh` | of an attempt to connect: Google handed over no lasting grant |
| `expired` | of an attempt to connect: it took too long or began elsewhere |

`connected` says whether an administrator connected the directory; `account` is the address of the Google account that granted the reading, `connectedById` the member who connected it, each `null` while it is not.
The grant itself is answered nowhere.

`POST .../read` reads both now, as the worker's passes do, and answers the same; from the console's own pages or with a token.
`DELETE` lets the Workspace's directory go and takes its grant back at Google: by a person signed in, on the console's own pages (`auth.session_required` for a token), and answers the same; it writes `workspace.directory_changed` with `directory: "unconnected"` by them, and the other administrators have [a notice](notices.md) of it.

Connecting it is a navigation, not a call: `GET /auth/google/directory` (`AUTH_ROUTES.directory`) from the settings sends an administrator's browser to Google's page, and Google sends it back to `/auth/google/callback`, the address registered for signing in, which tells the answer apart by the cookie the attempt left.
It comes back to `/settings?directory=connected`, or `?directory=<failure>` with `&google_project=<number>` for `api_off` where Google named the project (not `project`, which the pages read as a project of the console's own).
A navigation from anywhere else, a token, or a member who is no administrator is sent to `/settings` and begins nothing.
A grant is kept only where the directory's permission was granted, Google handed over a refresh token, the domain's users list with somebody in, and the administrator who finishes the attempt is the one who began it;
a grant that is not kept is taken back at Google, unless one is kept already, since Google treats the two as one grant.

The administrators who are in are told, under the kind `workspace` ([ADR-0243](../../adr/workspace.md)): once of a directory not read for hours or whose grant was taken back, and once of a Workspace's directory that is not connected, again only after it was connected and let go.
When a directory they were told of is read again, they are told that too, as news that asks nothing of them.
An administrator who lets the directory go is not told of it, and the other administrators are; connecting it tells nobody.

## `GET /api/v1/categories`

`{ "items": [category, ...] }`: the kinds of work tasks are sorted into ([ADR-0019](../../adr/board.md)), by name, for whoever is signed in or presents a token.
A category carries its `key` (what the command and the filters say; lowercase letters, digits and hyphens; immutable), `name`, `color` (one of `CATEGORY_COLORS`, a name the pages paint and never a value typed), `createdAt` and `updatedAt`.
Every workspace starts with `engineering`, `product`, `design`, `marketing` and `operations`.

## `POST /api/v1/categories`, `PATCH /api/v1/categories/<key>` and `DELETE /api/v1/categories/<key>`

Kept by an administrator, signed in or through their agent's token.
`POST` takes `key`, `name` and optionally `color` (default `gray`), answers `201` with the category and writes a `category.created` event in the workspace's own feed with `key` and `name`; a key taken is `category.key_taken`, and the workspace holds at most `MAX_CATEGORIES` (`category.too_many`).
`PATCH` takes any of `name` and `color`, answers the category and writes `category.updated` naming the `fields`; what is already so writes nothing; the key does not change.
A category's row on the page sends the one of the two that was changed there, and shows the other as it stands.
`DELETE` answers `204` and writes `category.removed`; a category tasks or goals are sorted into is `category.in_use` until they are moved out of it.

## `GET /api/v1/pictures?src=`

A picture from elsewhere, for a page that shows one ([ADR-0048](../../adr/documents-and-files.md)): the console fetches it and hands it over, so that the person's browser reaches nobody's server.
`src` is the https URL that names it, up to `MAX_URL_LENGTH`, on its default port and with no credentials in it; anything else is `request.invalid`.
For whoever is signed in, with a session or a token.
Fetched from a public address only, the host resolved first: an address of the console's own network, the loopback, a private or a link-local range, is `picture.refused` (`403`), and so is a redirect to one.
What comes back must say it is a picture (`image/*`) and be at most `MAX_FILE_BYTES`; the origin's error, its silence or anything else is `picture.unavailable` (`502`).
Answered with the picture's bytes and type, an `etag` of the bytes, `cache-control: private, max-age=86400`, so that a browser keeps it a day and asks with `if-none-match` after (`304`), and the headers a file is served with, under a policy that runs nothing.
The console keeps what it fetched in memory, within a bounded room, for an hour before it asks the origin again with what the origin said the picture was; keeps serving it for a day when the origin cannot be reached; and keeps a refusal five minutes, so that a dead link costs one try in a while.
One fetch at a time goes to an address, whoever asks for it meanwhile waiting for that one, and what the room cannot hold is let go of oldest first.
The pages read every picture from elsewhere through here, a person's picture from the git host included, and load nothing from elsewhere themselves.
