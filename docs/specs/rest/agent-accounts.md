# Agent accounts

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

An agent account is a member of its own ([ADR-0084](../../adr/agent-accounts.md) to [ADR-0089](../../adr/agent-accounts.md)):
a row of the directory with `kind: "agent"`, under the rules a person is under, an administrator where it is made one ([ADR-0180](../../adr/agent-accounts.md)).

## In the contract

- **A person** carries `kind` (`person`, or `agent`), `handle` (an agent account's, what the pages and the command call it by, `@mira`; `null` for a person), `title` (every member's, a line that says what they do;
  `null` for none) and `avatarParts` (what an agent account's avatar is drawn from: `set`, the version of the set of shapes, a place in it each for `palette`, `ground`, `form`, `material` and `accent`, and the seed `vein`, [as below](#get-apiv1agentshandle-and-patch-apiv1agentshandle); `null` for a person, whose picture is `avatar`).
- **`person.updated`**, an event of the workspace's feed: a member's title or login, a person's name or avatar at their sign-in, or an agent account's name or avatar, changed.
  Its data: `login`, `fields`, and `handle` for an agent account.
- **`agent.state_changed`**, an event of the workspace's feed ([ADR-0085](../../adr/agent-sessions.md)): how an agent account stands now.
  Its data: `login`, `handle`, `state` (`running`, `stopped`, `refused`, `failed` or `unheard`), `was` (the state before, `null` where none had been said), `detail` (why, in a few words, where one was said) and `until` (until when it stands so, where its runner said:
  the moment a usage limit resets, [ADR-0150](../../adr/transcript-and-usage.md)) and `window` (for `usage_limit`, the window the limit stands in by the name its product gave it,
  `5-hour` or `weekly`, where the product said which, [ADR-0232](../../adr/transcript-and-usage.md)).
  The window is, of those the product last said, the one that resets when the limit ends, within a minute; where the limit names no end, or several windows reset then, the one of them used up; and none is named where that is not one window (`usageLimitWindow` in the package).
  The event names the window the console had by the heartbeat that told the limit; the command and the pages read the same rule when they are asked, from what is kept then.
  Its actor is the account itself, whose runner said so; the supervisor whose `stop` stopped it; or nobody, where the console noted an account it has not heard from.
  It is told where the state changes, and where a usage limit comes or its moment moves while the account stands as `failed` all along, `was` then being `failed` too: an account that had failed for another reason, or was refused at the reset by a longer window, is said with the moment that holds now.
  So is work cut once too often (`cut_again`) while the account stood as `failed` for something else.
  Whom it reports to is told by it that the account was stopped, runs again after that, or goes on by itself with work that was cut; what broke is told by [a notice](notices.md), once it lasts, and so is its end.
  A plugin that carries notifications is handed the first three [in words](notices.md#what-the-feed-tells-of-an-agent-account).
- **`agent.sign_in_ending`**, an event of the workspace's feed that a console before 0.9 wrote, and none does since: that a sign-in ends is told by [a notice](notices.md).
  It said that an agent account's sign-in to its product ends within days, as its runner said with its heartbeat.
  Its actor is the account; its data: `login`, `handle`, `until` (when the sign-in ends) and `detail` (by whose word: `product`, the product's own, or `secret`, the day of the secret it signs in with).
- **`agent.move_changed`**, an event of the workspace's feed ([ADR-0412](../../adr/agent-accounts.md)): what became of a move of an agent account between a machine and its product's cloud.
  Its data: `login`, `handle`, `name` (`cloud` or `machine`, where to) and `detail`: `asked` and `called_off`, by whoever did, `called_off` by nobody where whoever asked supervises the account no more; `help` and `place`, by the account, which needs a hand or is ready with something missing there; and `moved`, by whoever moved it at once, and by nobody where the console did.
  Whoever asked is notified of the last three under the kind `agent`, but of what they did themselves, and the notification leads to `/agents/<handle>/cloud`, where what the account asks for stands.
- **A connection** ([Connecting an agent](tokens-and-sessions.md#connecting-an-agent)) may ask to be the account itself:
  `as: "self"` beside `agent` on `POST /api/v1/connect`, `as` answered by `GET /api/v1/connect/<code>`, and a claim that answers `{ "status": "signed_in", "session", "secret" }`, the command's session in place of a token; `GET /api/v1/me` says `session`, and a session its `kind` and `name`.

## `GET /api/v1/agents` and `POST /api/v1/agents`

`GET` answers `{ "items": [<agent>, ...] }`, the agent accounts the asker may see, as the people are seen ([ADR-0035](../../adr/workspace.md)), and the ones they supervise, those in first, by handle.
An agent is `{ "person", "manager", "supervised", "state", "work", "runner", "place" }`: the account as a member, a person object with `kind: "agent"`, its `handle`, its `title` and its `avatarParts`, and `invited: true` while nobody has signed in with it;
`firstSignIn`, while it waits for that sign-in at a git host, what the sign-in is held to ([ADR-0126](../../adr/agent-accounts.md)): `account`, `member` or `login`, as below, left out once it has signed in and under a provider that makes its own addresses;
whom it reports to, `null` where the asker may not see them; whether the asker supervises it: an administrator, or above it in the reporting line, its manager or the manager of one above them;
how it stands and what its runner last said of itself, `state` and `runner`, each `null` where there is nothing to say, and what it is at, `work`, left out where its runner does not run it, [as in An agent account's runner and its signals](agent-runner.md#how-an-agent-stands);
and, for whoever reads its runner, where it works ([ADR-0391](../../adr/transcript-and-usage.md)), `place`: `{ "works", "runner", "session" }`, on a `machine` or in its product's `cloud`; whether its runner is a `machine`'s or the `console`'s; and the address of its conversation there, `null` where none is known.
Supervision is one function of the policy, and what a supervisor may do of an agent account, the routes below that say so, nobody else may: an owner of a project it works in reads its runs and reports as anyone's, and nothing more.
An agent account is a member, so `GET /api/v1/people` lists it among the people too, and everything that names a person, a task's worker, a decision's decider, an event's actor, names it the same way.

`POST`, for an administrator, signed in or through their agent's token ([ADR-0021](../../adr/sign-in.md)), makes one and answers `201` with it.
It takes the account the agent will sign in with, as a listing names one, `host` (one the deployment signs people in through; `agent.unknown_host` otherwise) and `login` (as the host spells one); its persona, `handle` (2 to 39 lowercase letters, digits and hyphens, a letter or a digit first and last, none of the words the addresses and the command use, `RESERVED_HANDLES`:
`new`, `me`, `proposals`, `setup`, `invite`, `secret`, `secrets`, `signals`, `record`, `turns`, `messages`, `say`, `listen`, `hear`, `settings`, `move`, `tell`, `interrupt`, `stop`, `restart`, `reset`, `set`, `wake`; one among the workspace's agent accounts, `agent.handle_taken`;
it never changes), `name` (a line up to `MAX_PERSON_NAME_LENGTH`), `title` (optional, a line up to `MAX_PERSON_TITLE_LENGTH`), and its avatar, `avatarParts` with optionally the `avatarSeed` they were rolled from, or neither, and the console rolls the parts, from the seed where one is given;
`managerId`, an active member of the workspace, a person or an agent account, whoever makes the account where none is named (`agent.invalid_manager` for anyone else, or for one who reports to the account).
`settings` says where it runs from the start, `runs` and `driver` of [its settings](agent-runner.md) and no other key: with `runs: "hosted"` it is refused where nothing runs accounts (`agent.no_hosting`, `409`), and `host` and `login` may be left out, the two together ([ADR-0393](../../adr/agent-accounts.md)).
Such an account answers `@` and its handle as its `login`, no `invited` and no `firstSignIn`; nobody can sign in as it, and it writes no listing.
The account is made in no project ([ADR-0181](../../adr/agent-accounts.md)): it is in every project open to the workspace as every member is, and a private one lists it when an owner adds it.
The member's row is written at once, so that work is assigned to it before anyone signed in with it, and the login is let in as a listing lets one in ([ADR-0022](../../adr/workspace.md)); its first sign-in is the account's `person.joined`.
A listing made for the login before is the account's from then on, and a grant of the administrator's role that waits on it ([ADR-0244](../../adr/workspace.md)) waits on for the account's first sign-in.
A Workspace makes its own addresses: there the account may be made on the way, and the first sign-in with that address binds the provider's account to the row.
At a git host a login goes to whoever registers it, so the account has to be the organization's before it is added here, as the pages, the command and the guide say, and the console holds the first sign-in to more than the name ([ADR-0126](../../adr/agent-accounts.md)).
Where the deployment names the organization at the host, the console asks it, as the account is added, which of its members the login is, in one question whose answer says both that the login is a member and which account the membership is of, so that no account that came to carry the name between two questions is read in its place, and binds the row to the host's id of that account:
`firstSignIn` is `account`, that account alone is let in as this one, whatever it is called by then, and whoever else comes to carry the name is refused while the account waits.
Where the organization has no member called so, or cannot be asked, the account is added all the same, not confirmed: `firstSignIn` is `member`, and its first sign-in binds it only where the organization says, at that sign-in, that the login is a member; anyone else under the login is refused.
Where the deployment names no organization, nothing can say which account a login is: `firstSignIn` is `login`, and until the account has signed in the console lets in whoever holds the login, as a listing does.
A login that is, by the host's id, an account a member already is, under whatever name the console last saw, is that member (`agent.login_is_member`, or the member made the account where `convert` asks); and where the host said which account the login is, a member bound to another account is not the one named, whatever the console last saw them called:
the name was theirs and is another account's now, so they are neither refused for nor made the account, with `convert` or without, and the account is added beside them, let in by the organization where a listing of theirs still spells the name.
An account added and not used is deactivated, which takes its listing away.
The name and the picture stay the console's: a sign-in writes the login as the provider spells it now, and neither the provider's name nor its picture.
It writes `person.listed` with `login` and `handle`.

With the account the console makes its onboarding ([ADR-0181](../../adr/agent-accounts.md)):
its first message to the account, a `wake` of source `console` under the reference `onboarding` (`ONBOARDING_KEY`), sent by nobody, on the account's record of signals ([runner.md](../runner/the-boards-wakes.md)), written in the transaction that makes the account, so that there is an account with its message or neither.
It says what the agent does itself and what it cannot, to be asked for as decisions, in the words of the services the workspace names (`onboardingOf` in the package), within `MAX_SIGNAL_LENGTH`, and nothing is asked there of the account it signs in with, which comes before it.
Words that would pass the bound, which a workspace that names more services than most, five messengers say, or names of an unusual length reach, are cut in what the message lists, at the last whole line that leaves room, with a line that says so; how the setup ends, the message's last paragraph, is kept after that line.
The line of how help is asked, which an account whose list was cut needs most, is cut at a sentence's end where it does not fit whole, its rule first.
Where not even its rule fits, the cut falls before its heading: no heading is left standing over nothing.
Whatever the services are, it says the one rule and how help is asked: the agent does everything it can itself, and asks for help only with what it cannot do ([ADR-0152](../../adr/agent-conduct.md)).
It names the account's own address where the account signs in with one, the login it was made with, and has it ask which address an invitation goes to where it does not, offering none; and it says that it is a message and no task;
that a decision is asked on a task the account writes for its setup in a project it is in (`console task new "Set up @<handle>" --project <key> --take`), whose run stays open while a decision waits, the answer waking the account;
that where it is in no project yet it says what it needs in its answer, which its supervisors read on its page; and that when nothing waits on anyone it says to its manager what is set up and what is not.
The message waits on the account's record until a runner first connects, which is handed it as any signal not delivered yet, once.
No page shows it while it waits: whoever supervises the account reads it, and whether it was delivered, with `console agent signals <handle>`.
No task is made and nobody is listed in a project.

A login a member already carries is refused, `409` `agent.login_is_member`, unless the input says `convert: true` ([ADR-0104](../../adr/agent-accounts.md)): a persona's proposed login may spell a colleague's, and nobody is made an agent account by a name that happens to be theirs.
With `convert`, the member is made the account, once: the member's own row becomes the account, with everything it did and the sessions and tokens it holds, and the board is told with `person.updated` (`login`, `handle`, `fields: ["kind"]`).
The member keeps the role they have, an administrator's too, the only one's among them ([ADR-0180](../../adr/agent-accounts.md));
a login that is an agent account already is `agent.exists`, whatever `convert` says; `convert` asks nothing of a login nobody carries.
Where the workspace holds as many agent accounts as its deployment lets it, one more is `workspace.too_many_agents` (`409`), made new or of a member, asked after everything the request itself may have wrong ([ADR-0365](../../adr/workspaces.md)).
`kind` never goes back.

What `PATCH /api/v1/people/<id>` says of a member it says of an agent account, `role: "admin"` among it ([ADR-0180](../../adr/agent-accounts.md)), with one refusal: `managerId: null` is `person.manager_required`, since its manager is replaced and never taken away.
An agent account that administers is an administrator in every route, and a supervisor of every agent account but itself: what a supervisor alone does it is refused of its own account (`403` `auth.forbidden`), a stop its supervisors set among it;
and it names no manager of its own (`managerId` on its own id, `403` `auth.forbidden`, and nothing of the patch is written), since its manager supervises it and who supervises it is another's to say.
What is another administrator's to do so, its manager, an erasure of whoever is above it in its reporting line and an event of its transcript taken out, waits in a workspace it administers alone until it makes a member an administrator, and the refusal says so.

## `GET /api/v1/agents/proposals?count=&lang=`

A few personas to choose from, for whoever makes an account: `{ "items": [{ "seed", "name", "handle", "avatarParts" }, ...] }`, `count` of them, 4 where none is said and 12 at most (`request.invalid` otherwise).
The seed is the console's own, rolled again at each asking; the name is one of those the package ships, in the language `lang` names (a language tag), else the asker's own, else the workspace's, else English, no name twice in one answer;
the handle is the name's, or the first of `mira-2`, `mira-3` and on that no agent account of the workspace has; the parts are the seed's, as the package rolls them (`rollAvatar`), so that the same seed draws the same avatar wherever the package is.
For an administrator.
A suggestion, edited freely: what is sent to make the account is whatever its maker settled on.

## `GET /api/v1/agents/<handle>` and `PATCH /api/v1/agents/<handle>`

`GET` answers one agent account by its handle, as `GET /api/v1/agents` answers one, with `accounts` beside:
the accounts it holds elsewhere ([ADR-0089](../../adr/agent-accounts.md)), an object of what it is called at each service by the service's short name (`{ "github": "acme-mira" }`), and no secret, for whoever sees the account, so that taking it out knows what to close.
`agent.not_found` for a handle that is none, or the handle of an account the asker may neither see nor supervise.

`PATCH` keeps the account's persona, for a supervisor, signed in or through their agent's token: `name`, `title` (`null` for none) and `avatarParts`, with `avatarSeed` beside the parts where they were rolled from one (`null` for parts chosen by hand); one or more, `request.invalid` with none.
It answers the agent, and writes `person.updated` with `login`, `handle` and the `fields` that changed, among `name`, `title` and `avatar`; what is already so writes nothing.
Whoever sees the account and does not supervise it is `auth.forbidden`.
The handle never changes, and neither does what the account signs in with: its login is the provider's, as a person's is.
An account made with none is given one with `host` and `login`, the two together, by an administrator alone and once: from then on it is let in, and its first sign-in held, as of one made with that login.
Refused with `agent.has_login` where it has one, with `agent.login_taken` where another member signs in with it or the host says that the account there is another member's (`409` each), and with `agent.unknown_host`.
Until then its invitation is refused with `agent.no_login` (`409`), since a machine's command signs in as the account.

`PATCH` also records the accounts it holds elsewhere, `accounts`, for a supervisor and for the account itself, which keeps nothing else of itself here: a service named with a name is kept, one named with `null` is taken away, one left out stays as it is.
A service is spelled as a kind is, lowercase letters, digits and hyphens; a name is a line up to `MAX_ELSEWHERE_NAME_LENGTH`; an account records up to `MAX_AGENT_ELSEWHERE` (`agent.too_many_accounts`, 409).
It answers the agent with its `accounts` as they are from then on, and writes `person.updated` with `fields: ["accounts"]`, once for a request that changed any; what is already so writes nothing.

And it keeps the hours of the account's day ([ADR-0085](../../adr/agent-sessions.md)), for a supervisor and for the account itself: `dayStart` and `dayEnd`, each an hour and a minute as `09:00` in the workspace's time zone, or `null`, which is the usual start, `DEFAULT_DAY_START`, and a day with no end.
The console sends the account its briefings by them ([runner.md](../runner/the-boards-wakes.md)).
An agent read by a supervisor or by itself carries `hours`, `{ "dayStart", "dayEnd" }`, the start as it is acted on; a change writes `person.updated` with the `fields` that changed, `dayStart` and `dayEnd`.
The page's forms of the persona and of the day send what was changed on them, and show what was not as it stands.

An avatar is nothing but its parts ([ADR-0084](../../adr/agent-accounts.md); [ADR-0097](../../adr/look.md)):
a person object carries `avatarParts`, `{ "set", "palette", "ground", "form", "material", "accent", "vein" }`, each a whole number from 0 to 255 beside the set's version, and whoever shows the picture draws it with the package (`avatarPixels`, `avatarDataUrl`, the `Avatar` component).
The console serves no picture of an agent account, and takes none: `avatar` is `null` for one.
`palette`, `ground`, `form`, `material` and `accent` are each a place in the set `set` names by its version, counted round the end of what the set has, so that parts a reader's set does not have still draw:
`palette` among its ramps of colours, `ground` among its grounds, `form` among its bodies, `material` among what lies on a body's surface, and `accent` among what stands beside a body, `0` being nothing.
The names are older than the set and say only which list each is a place in.
`vein` is the seed the faint squares on the ground are strewn by.
A released set never changes.

## `GET /api/v1/agents/<handle>/sign-ins` and `DELETE .../sign-ins/<id>`

Where an agent account is signed in, for its supervisors ([ADR-0084](../../adr/agent-accounts.md)):
`GET` answers what [`GET /api/v1/sessions`](tokens-and-sessions.md#get-apiv1sessions-delete-apiv1sessionsid-and-delete-apiv1sessionsothers) answers the account itself, its browsers and its commands, none of them `current`, and the living ones alone, with no `past`:
an account's past sign-ins are its own to read ([ADR-0256](../../adr/sign-in.md));
`DELETE` ends one, which is good for nothing from the next request, is kept among the account's past sign-ins as ended by a supervisor, and answers `204` (`session.not_found` for one that is not the account's, or ended already).
On the console's own pages, by a person signed in, never with a token or a command's session (`auth.session_required`), as a member's own sessions are; `auth.forbidden` for whoever sees the account and does not supervise it.
How a lost machine is dealt with: a supervisor ends the session there, and the account signs in again elsewhere.

## `GET /api/v1/me/manager`

`{ "manager": person | null, "administrators": [person, ...] }`: whom whoever asks reports to, a person or an agent account, whatever they are and whether they are still in, or `null` for nobody;
and the administrators of the workspace who are in, by login, who stand in where there is nobody or the manager is out, without whoever asks, where they are one: nobody stands in for their own manager ([ADR-0180](../../adr/agent-accounts.md)).
For every member, with a session or a token.
A manager is whom a member turns to first, and who is answerable for an agent account; it is no rule of the board, where a decision is addressed to whomever the asker names.

## The invitation: `/api/v1/agents/<handle>/invitation` and `GET /api/v1/setup/<code>`

The invitation that leads a machine to an agent account ([ADR-0088](../../adr/agent-accounts.md)), and what its code opens.
Both exist where the deployment signs people in, and nowhere else.

`GET`, `POST` and `DELETE /api/v1/agents/<handle>/invitation` are a supervisor's, an administrator or whoever is above the account on its reporting line, with a session or a token ([ADR-0021](../../adr/sign-in.md)): `auth.forbidden` for a member who sees the account and supervises nothing of it, `agent.not_found` for a handle that is none.
`GET` answers `{ "invitation": { "createdAt", "expiresAt", "by": person | null } | null }`, the invitation as it stands, or `null` where none was made or its day has passed; never the code.
`POST` makes one, in place of the one there was, and answers `201` with `{ "invitation", "code", "command" }`: the code, eight characters of the alphabet of connection codes in two groups (`ABCD-EFGH`), which is answered this once and of which the console keeps the hash alone; and the command that sets a machine up with it, `console agent setup --console <the console's origin> --code <code>`.
An account has one invitation, good for `INVITATION_DAYS` (7) days or until the account's command has signed in, whichever is first: a connection approved `as: "self"` for the account ends it.
`DELETE` takes it away and answers `204`, whether there was one.
An invitation is on no feed; the console logs who invited which account, and never the code.

`GET /api/v1/setup/<code>` is read without a sign-in, by whoever holds the code, typed in any case and with or without its hyphen.
It answers `{ "account": { "handle", "name", "title", "login", "host", "avatarParts" }, "workspace": { "name", "handle", "domain", "services" }, "driver", "console": { "url" }, "expiresAt" }`:
which account the setup is for, the login it signs in with and the provider it signs in through, the names and the services of its workspace ([ADR-0089](../../adr/agent-accounts.md)), the driver the account's settings name, `null` where they name none, so that the machine is looked at for that product ([ADR-0385](../../adr/agent-settings.md)), and the console to come back to.
Nothing secret is among them, nothing by which the account or anyone is entered, and nobody else of the workspace.
A code that opens nothing is `setup.not_found` (404), one answer whatever the reason: no invitation was made with it, its day has passed, it was taken away or made again, the account's command has signed in, or the account is out.
It is answered with `cache-control: no-store`.
The code is an invitation and no credential: it says which account a setup is for, and gives nobody the account.

The guide is made from that answer by the package (`setupGuideOf`, `setupGuideText`), for that account and those services:
first the line itself, which a session on the agent's machine is told and does the rest from, then what has to be there for it, then the rest: what the agent asks the person at the machine for and how the account signs the command in as itself, what the agent does when it starts, how it signs in elsewhere in a browser, and what it asks for where it cannot.
It says what has to be there at a service and never who makes an account there ([ADR-0094](../../adr/agent-accounts.md)).
`console agent setup --console <origin> --code <code>` prints it for the agent, without the line it was just given, and the page `/setup/<code>` shows it to a person, the line and what has to be there open and the rest folded, who is asked for no sign-in there ([cli/setting-a-machine-up.md](../cli/setting-a-machine-up.md)).
