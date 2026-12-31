# The workspace, its people and projects

A page of [the command line's specification](../cli.md), which says what holds for every command.

## Commands for the workspace and its people

| Command | Asks the console | Says |
|---|---|---|
| `categories` | `GET /api/v1/categories` | one line per category: key, name, colour |
| `workspace` | `GET /api/v1/me` | the workspace's settings ([ADR-0035](../../adr/workspace.md)) |
| `workspace edit [--name <name>] [--people-visibility <everyone\|shared-projects>] [--week-start <auto\|monday\|sunday>] [--time-zone <zone\|none>] [--language <en\|ko\|none>] [--handle <name\|none>] [--domain <domain\|none>] [--service <role>=<kind\|none>[,<parameter>=<value>]...]...` | `PATCH /api/v1/workspace` | the settings as they are now; for an administrator |
| `workspace public [--sign-in-note <line\|none>] [--sign-in-link <https address\|none>] [--contact <line\|none>] [--policy-link <https address\|none>]` | `PATCH /api/v1/workspace` | what the workspace says to whoever is not in, as it is now ([ADR-0346, ADR-0347](../../adr/pages.md)); for an administrator |
| `workspace usage` | `GET /api/v1/workspace/usage` | what the workspace holds against what it may, a line a thing counted: how much there is, the bound where its deployment set one, and `nearly full` or `full` ([ADR-0365](../../adr/workspaces.md)); for an administrator |
| `workspace pack-token --connect` | `POST /api/v1/workspace/pack-token/connect`, then `POST .../pack-token/connect/claim` at the interval the deployment named, until the token is kept or the request ended | the page at SkillCDN and the code for a person who may open the repository, then that the pack is connected and the workspace's settings as they are now, never the token |
| `workspace pack-token --stdin`, `workspace pack-token --remove` | `PUT /api/v1/workspace/pack-token` with the token read from standard input, or `DELETE /api/v1/workspace/pack-token` | the workspace's settings as they are now, saying when its SkillCDN token was set and never the token: what every project with no address and no token of its own reads the organization's pack with; for an administrator |
| `workspace pack-keeper <member\|none> [--round <HH:MM\|none>]`, `workspace pack-keeper --round <HH:MM\|none>` | `GET /api/v1/people?login=` for the member, then `PATCH /api/v1/workspace` with `packKeeperId`, `packRoundAt` or both | the workspace's settings as they are now, with who keeps the organization's skills and the hour of their round ([ADR-0178](../../adr/skills.md)): a member by login or handle, a person or an agent account, `none` for nobody |
| `people` | `GET /api/v1/people` | one line per person the person sees (everyone, or, while the workspace narrows the people a member sees, those they share a project with, the administrators and their own reporting line): login, name and what they do where a title says, role in the workspace, and `deactivated` for one taken out |
| `person <member>` | `GET /api/v1/people?login=` for the id, `GET /api/v1/people`, `GET /api/v1/teams` | one member as `people` prints them, then the teams they are in and who reports to them, among those the asker sees, and of an agent account the command that says how it stands; who is not in the asker's listing is `person.not_found` |
| `person role <member> <admin\|member>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` | the person as they are now; for an administrator |
| `person manager <member> <manager\|none>` | `GET /api/v1/people?login=` for both ids, then `PATCH /api/v1/people/<id>` with `managerId` | the person as they are now, with whom they report to: the reporting line of the directory, another active person who does not report to them, or none; for an administrator (`person.invalid_manager`); `console people` shows it beside each person |
| `person title <member> "<title>"\|none` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `title` | the person as they are now, with what they do after their name: a line up to `MAX_PERSON_TITLE_LENGTH`, or none; every member's, for an administrator, and of an agent account for its supervisors too ([ADR-0084](../../adr/agent-accounts.md)) |
| `person email <member> <address\|none>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `email` | the person with their work email, which `console people` prints in angle brackets where the console answers one, to an administrator and for oneself ([ADR-0069](../../adr/workspace.md)); for an administrator |
| `person add <login> [--host gh\|google]`, `person remove <login>` | `POST /api/v1/listings`; `GET /api/v1/people` for the id, then `DELETE /api/v1/listings/<id>` | the login let in (the host read off the login unless `--host` says: an address is Google's, anything else the git host's), and that an erasure which waited for its member is called off by it, or that it is let in no longer; for an administrator ([ADR-0022](../../adr/workspace.md)) |
| `person deactivate <member>`, `person reactivate <member>` | `GET /api/v1/people?login=` for the id, then `PATCH /api/v1/people/<id>` with `status` | the person as they are now: out, refused on every request with their agents, or back in; for an administrator; never a person the organization let in |
| `person erase <member> --for-good [--now]` | `POST /api/v1/people/<id>/erase`, `now` by the flag | the day they are erased, seven days on, and the command that calls it off; once erased, the id what they wrote stays under and when, how it stands, and the workspace's lines with the same name and what changes them; for an administrator, of a member already out, and `--now` for one who runs the whole console; refused without `--for-good` ([Erasing a member](../rest/erasing-a-member.md)) |
| `person erase <member> --call-off` | `DELETE /api/v1/people/<id>/erase` | the person as they are, whom nothing waits for now; for an administrator, to whom `console people` prints the day of each who waits |
| `person erase --writer <source>:<account> --for-good` | `POST /api/v1/outsiders/erase` | in counts, never the account: what the console kept of someone outside who wrote to its agent accounts at a messenger, removed by the account a wake names them by, and what was not reached, with what to do; for an administrator; refused without `--for-good` or with no writer's id; asks until all was read, with what went so far on standard error ([Erasing a member](../rest/erasing-a-member.md)) |

Some commands need more than their row:

- `workspace`: its name, who sees whom on the People page (`everyone`, or `shared_projects`), the day the calendars begin a week on, its time zone, its language for whoever has none of their own ([ADR-0081](../../adr/pages.md)), where the organization's skills come from and,
  where the console says it, who keeps them ([ADR-0178](../../adr/skills.md)), the keeper called as the people's list calls them (`GET /api/v1/people`, asked only where a keeper is named), and the most days a token may last.
  Where the workspace says anything to whoever is not in, two lines more: the sign-in page's note and its link, and the contact and the policy of the page of what the console keeps.
  Keeps the time zone on the login, as `whoami` does.
  Needs no project.
- `workspace public [--sign-in-note <line|none>] [--sign-in-link <https address|none>] [--contact <line|none>] [--policy-link <https address|none>]`:
  what the workspace says to whoever is not in ([The workspace](../rest/workspace.md#patch-apiv1workspace)), changed only in what the flags say, `none` or a blank taking one away, as an emptied field of the settings' form does, and printed as its two lines, `none` for what is not said; a form of its own, since anyone reads what it sets.
  An address the rule does not take, or a line with nothing in it a reader sees or with a character that hides, as the one that joins an emoji from several does, is a misuse said before anything is sent, by the rule the console refuses it with.
  Nothing the command was given is printed back, in a flag or as a stray word beside the flags, since an address may hold a password.
- `workspace edit [--name <name>] [--people-visibility <everyone|shared-projects>] [--week-start <auto|monday|sunday>] [--time-zone <zone|none>] [--language <en|ko|none>] [--handle <name|none>] [--domain <domain|none>] [--service <role>=<kind|none>[,<parameter>=<value>]...]...`:
  The name is sent with the one the workspace has, which the command reads first and says on standard error, `It was called Acme.`; `workspace.changed_meanwhile` where somebody named it in between.
  The time zone is an IANA name the console knows (`request.invalid` otherwise), and `none` takes it away; the command keeps the zone on its login and prints moments in it from then on.
  The language is one the console speaks, and `none` takes it away, English then.
  `--handle`, `--domain` and `--service` name what the workspace's agents work with ([ADR-0089](../../adr/agent-accounts.md)): the organization's short name, its domain, and a service for a role, `identity`, `git` or `messenger`, as `git=github,organization=acme`, given again for another role, `=none` to take one away; `console workspace` prints them.
  A workspace names several messengers ([ADR-0324](../../adr/agent-accounts.md)): every `--service messenger=<kind>` of one line together is its list of them, in that order, as `--service messenger=slack,workspace=acme.slack.com --service messenger=discord,server=112233445566778899`, so the ones that stay are named too;
  `messenger=none` stands alone and takes them all away, a misuse (2) beside another.
  A value that is had by copying a link is taken as the link and sent as what it holds: for `discord`, `server=https://discord.com/channels/<server>/<channel>`, the link of any channel or message there, is the server's id;
  for `slack`, `workspace=https://acme.slack.com/archives/<channel>`, any link of the workspace, is `acme.slack.com`.
  A link that holds none, a direct conversation's or one of `app.slack.com`, goes as it is and is refused; the Settings page takes the same links, and the REST API the value alone.
  A kind and a `host` are taken in small letters, as `--domain` is, there and on the Settings page.
  The command sends the first as `messenger` too.
  Since the line is the whole list, the command reads the workspace before the change, one request more, where a `--service messenger=` is on it, and says on standard error each kind named before and not after: `No longer named as a messenger: discord.`
- `workspace pack-token --connect`: it ends with `1` when the code expired, the request was declined or SkillCDN refused; for an administrator ([ADR-0036](../../adr/pack.md)).
- `workspace pack-keeper <member|none> [--round <HH:MM|none>]`, `workspace pack-keeper --round <HH:MM|none>`: `--round` an hour of the day in the workspace's time zone, `none` for no round.
  For an administrator; `workspace.keeper_not_found` for a member who is not in.
- `people`: an agent account with its handle after its login (`carol @mira`), as `agent account`, and `not signed in yet` while nobody has signed in with it; then, where they see everyone, one line per login let in that nobody has signed in with yet.
  Needs no project.

## Commands for teams, projects and members

| Command | Asks the console | Says |
|---|---|---|
| `teams` | `GET /api/v1/teams`, and `GET /api/v1/people` for the logins | one line per team ([ADR-0073](../../adr/workspace.md)): its key ([ADR-0074](../../adr/workspace.md)), its name, how many are in it, and their logins |
| `team <key>` | `GET /api/v1/teams`, `GET /api/v1/people` | one team: its key, its name, how many are in it, and a line for each as `people` prints them, with what they do; `team.not_found` where none has the key |
| `team new <key> "<name>"`, `team rename <key> "<new name>"`, `team remove <key>`, `team add <key> <member>`, `team drop <key> <member>` | `POST /api/v1/teams` with the key and the name; `PATCH` or `DELETE /api/v1/teams/<key>`; `GET /api/v1/people?login=` for the person, then `POST /api/v1/teams/<key>/members` or `DELETE .../members/<person id>` | the team as it stands, with its key and its members' logins; for an administrator. |
| `project <key>` | `GET /api/v1/projects/<key>` | the project in full: what it is, its mark, its skills address, what the person is in it |
| `project new <key> <name> [--description <markdown>\|--file <path>] [--visibility workspace\|private] [--skills <address>\|none] [--color <name>] [--symbol <text>] [--glyph <name>]` | `POST /api/v1/projects` | the key and the name; the person is its owner; `--glyph` names an icon of the console's pack for the mark, and a name that is none of the pack's is answered with the pack's names before anything is sent; for an administrator ([ADR-0045](../../adr/workspace.md)) |
| `project edit <key> [--name <name>] [the same flags; `none` clears]` | `PATCH /api/v1/projects/<key>` | one line that names the fields sent, by the words of their flags (`Changed on project ops: name, skills.`), then the project's head as it is now, as `project <key>` begins: name, visibility, the person's role, skills address, mark, pack token, and when it was archived where it was; never the description, which `project <key>` prints ([ADR-0218](../../adr/cli.md)). |
| `project archive <key>`, `project restore <key>` | `POST /api/v1/projects/<key>/archive`, `POST /api/v1/projects/<key>/restore` | that the project is archived: out of the listings and written in by nobody, its record read as before by its key, and the line that brings it back; or that it is restored, in the listings and worked in again as it was left |
| `project icon <key> <file>`, `project icon <key> --remove` | `POST .../icon` as a form, or `DELETE .../icon` | the project's head as it is now, its image among it |
| `project pack-token <key> --connect` | `POST .../pack-token/connect`, then `POST .../pack-token/connect/claim` at the interval the deployment named, until the token is kept or the request ended | the page at SkillCDN and the code for a person who may open the repository, then that the pack is connected and the project's head as it is now, never the token; `1` when the code expired, the request was declined or the deployment refused; for an owner ([ADR-0036](../../adr/pack.md)) |
| `project pack-token <key> --stdin`, `project pack-token <key> --remove` | `PUT .../pack-token` with the token read from standard input, or `DELETE .../pack-token` | the project's head as it is now, saying when the SkillCDN token was set and never the token; for an owner ([ADR-0028](../../adr/pack.md)) |
| `members` | `GET .../members` | one line per member: login, role, since when; in a project open to the workspace, everyone of it ([ADR-0035](../../adr/workspace.md)) |
| `member <member>` | `GET /api/v1/people?login=` for the id, `GET .../members` | the member's line of `members`; `member.not_found` where they are not listed |
| `member add <member> [--role owner\|member] [--project <key>[,<key>...]]`, `member role <member> <owner\|member>`, `member remove <member>` | `GET /api/v1/people?login=` for the id, then `POST .../members` (once per project when `--project` names several with commas), `PATCH .../members/<id>`, `DELETE .../members/<id>` | the member as they are now, or that they are no longer listed; with several projects, one line per project, a person listed already said so |
| `category <key>` | `GET /api/v1/categories` | the category's line of `categories`; `category.not_found` where none has the key |
| `category new <key> <name> [--color <name>]`, `category edit <key> [--name <name>] [--color <name>]`, `category remove <key>` | `POST /api/v1/categories`, `PATCH .../categories/<key>`, `DELETE .../categories/<key>` | the category as it is now, or that it is gone; for an administrator |

Some of these need more than their row:

- `team new <key> "<name>"`, `team rename <key> "<new name>"`, `team remove <key>`, `team add <key> <member>`, `team drop <key> <member>`: The key is a project key's shape, one among the teams' and the projects' keys, and never changes.
- `project edit <key> [--name <name>] [the same flags; `none` clears]`: `--json` is the project whole; for an owner.
- `member add <member> [--role owner|member] [--project <key>[,<key>...]]`, `member role <member> <owner|member>`, `member remove <member>`: for an owner.
  In a project open to the workspace everyone is a member already: `add` lists an owner with `--role owner` and refuses a member (`member.open_project`), `role <member> owner` lists one and `role <member> member` takes the listing away, `remove` takes a listing away and the person stays a member.

Two rows need more than they hold:

- `project new <key> <name>`: last, the line that binds this directory to the project, `console use <key>` with the `--url` and the `--account` this command was given.
- `project archive <key>`, `project restore <key>`: One that stands so already is answered the same.
  For an administrator, a person or an agent account, and no owner ([ADR-0193](../../adr/workspace.md)).
  While a project is archived every command that writes in it is answered `project.archived`, with the line that restores it, the project's key in it as the refused address named it, or `console projects --archived` where that address named none, both at the console that refused, and `project <key>` says when it was archived.

## Configuring, as the person

What an administrator or an owner does on the pages, their agent does with `people`, `person`, `project`, `members`, `member`, `category` and `rules write` ([ADR-0021](../../adr/sign-in.md)): the console decides on every request with the same roles, so a member's agent is refused what a member is (`auth.forbidden`), and the event names the agent beside the person.
The page of each (`console help <command>`) says its limits, and a refusal says the way on when it comes. These are the codes:
`project.key_taken`, `project.invalid_address`, `project.invalid_icon`, `member.invalid_person`, `member.exists`, `member.not_found`, `category.key_taken`, `category.in_use`, `category.too_many`, `person.last_admin`, `person.of_organization`, `listing.exists`, `listing.unknown_host`.
A member is named as wherever a command takes one, by login, by `@handle` or by the handle alone ([The commands](../cli.md#the-commands)); `console people` lists the logins and the handles.
The tokens themselves have no command but `logout`, which gives the command's own up: they are made and removed on the Agents page, signed in, so that a token which leaks cannot outlive its removal.
