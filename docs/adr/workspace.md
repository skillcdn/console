# Decisions: the workspace

Who is in a workspace and who administers it, how the organization and the Workspace's directory are read for that, projects with who makes and archives them, who may see whom, the work email and teams.
How a member signs in, and what becomes of the token of someone who is out, is in [sign-in.md](sign-in.md); an agent account as a member, its manager and its supervisors are in [agent-accounts.md](agent-accounts.md).
What a plugin reads of the people and whom a role of one goes to is in [plugin-permissions.md](plugin-permissions.md); the image's role `admin` beside the others is in [deploy.md](deploy.md).
How these pages are kept is in [README.md](README.md).

## ADR-0022: Who is in is the console's own record, and an administrator keeps it

A member's row says whether they are in and what let them in at their last sign-in: the organization at the git host, the Workspace domain, or an administrator's listing of their login.
The configuration names what vouches, never who, and what it no longer names takes its people out.
Nobody is deleted: a member taken out is kept with everything they did and refused on every request, their tokens too (ADR-0044), until an administrator erases them (ADR-0352).
An administrator lets a login in, by a listing or an agent account made for it (ADR-0084), bound to the provider's account at its first sign-in at the latest (ADR-0126), and takes a member out; of those the organization let in the organization alone says, read through a GitHub App at sign-in and on a schedule, by the account's id.
A Workspace domain is read as ADR-0242 says, and ADR-0244 says who administers.
Why: a list in the configuration needs a redeployment to change, an organization at a git host knows who is in it, and what is on the board names the people who made it.
Rejected: reading the organization with the person's own token, since the console keeps nothing of it; roles taken from the organization's, where an owner is no administrator here.
Spec: [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/people?login=`", "`PATCH /api/v1/people/<id>`" and "`POST /api/v1/listings` and `DELETE /api/v1/listings/<id>`"; [deploy/README.md](../../deploy/README.md), "Signing in".

## ADR-0352: An administrator erases a member who is out: what says who they were goes, what they wrote stays

An erasure is for good: the member's row stays as an anchor that says nothing of who they were, and what they wrote stays under it, by a removed member.
What was kept for them goes, and an agent account's secrets, signals with their files, machines and transcript with it, which amends ADR-0086: whole sessions, so that every other one's chain still verifies.
What the console itself wrote names nobody afterwards: the feed's lines, what it told other accounts, and the agent they acted through.
An erasure is a job of short steps, each a transaction, that can be asked again and always gets further: the first marks the member and keeps their names for the steps alone, the request goes on for seconds, the worker until all is done.
A name goes by the id beside it, a line's or a message's to an agent account, and a run's agent by whose run it was; by its text only in what is older than the ids or was asked of a plugin's command, and while no other member carries it, or else it stays and the answer says so.
Words of somebody else that a message carries stay as written; so do the workspace's own lines, and the answer says which hold the name.
What writes for a member asks again whether they are in, under a lock on their row; a plugin acting of itself goes on without whoever enabled it.
A member who is in is refused: taking out is where the last administrator is kept; nobody erases themselves, nor an agent account its managers as they stand, of whom its own alone it cannot change.
Why: people from outside come in and ask to be forgotten, and what they wrote is the team's work; a login is the provider's to give again, so only an id says whose a line is.
Rejected: deleting the row, which every task and comment refers to; erasing a member who is in, an easier mistake than two acts; searching texts for a name, which finds some and promises all; one transaction over all of it, which holds up sign-ins and ends at a timeout; an advisory lock, which any role of the database may take.
Spec: [rest/erasing-a-member.md](../specs/rest/erasing-a-member.md), "`POST /api/v1/people/<id>/erase`".

## ADR-0406: Taking out keeps everything, and erasing begins seven days after it was asked for

Taking out is a flag: it loses nothing, and taken back in they go on where they were, an agent account with all it keeps; a test holds every table to it.
Erasing (ADR-0352) is asked for of a member who is out, and waits `ERASURE_WAIT_DAYS` on their row: every administrator sees the day and may call it off, and whatever takes the member back in ends it, a listing for their login too.
It begins at once only where that is said, by a second flag or their name typed, and for whoever runs the whole console: an administrator, who among several workspaces operates the deployment too (ADR-0367).
The control database says that of the account they sign in with; unknown or unanswered is no, as is a sign-in another made.
It is the same for a person and an agent account.
Who administers alone reads that one waits, on the member and in the feed; a plugin is told as it happens, and before that only where it reads the directory.
Why: nothing brings an erased member back, and a slip is seen within days, often by somebody else; whoever asks to be forgotten is out at once either way.
Rejected: erasing given up for the flag alone, since a person may ask for theirs to go; an archive of the erased, which keeps what was to go; waiting for a second administrator's word, where many workspaces have one.
Spec: [rest/erasing-a-member.md](../specs/rest/erasing-a-member.md); [cli/workspace-people-and-projects.md](../specs/cli/workspace-people-and-projects.md).

## ADR-0407: A workspace that is not served stands still, and its dates move on as it is served again

While a workspace is suspended or closed (ADR-0370) its time stands still: what counts by time goes on from its opening as if none had passed.
The opening does it in one step in its database, before the registry says that it is served: good sign-ins and tokens keep the time they had left, runs and agents' sessions their silence, whoever waits to be erased their days, and a runner has its five minutes from there.
What had ended stays so. No erasure begins meanwhile; one that had begun goes on.
Until when it was taken out is written with the dates, so that an opening cut off, or run twice, takes out what is left; where the database does not answer, nothing is opened.
What is of the calendar or kept elsewhere does not move: due days, an agent's own wakes, a plugin's `retention`, a product's sign-in, a browser's cookie.
Why: counted through, a week closed ended every run, missed every runner, signed people out and erased who waited.
Rejected: a condition in every reader, which the next forgets; leaving it to whoever serves it first, where two may.
Spec: [deploy/workspaces.md](../../deploy/workspaces.md), "The words of `admin workspace`".

## ADR-0353: An erased account's handle stays taken by its digest, and a plugin that hears the console is told of every erasure

The anchor of an erased agent account keeps the SHA-256 of its handle and nothing else of it, and no account is made with a handle whose digest stands there.
An erased member's login becomes `removed member`, which no provider's login can be, for a client that knows nothing of `erased`; the pages put their reader's words in its place.
`person.erased` reaches every plugin that holds `events:console` and names the hook, whatever else it may read, with the member's id and no name: a plugin that keeps data of a person removes it then.
One that was off hears of it as it is enabled again, and of nothing else that passed meanwhile.
Why: a mention is stored by id and names nobody new, but `@mira` in an old comment would read as whoever took the handle next; a person's login is the provider's to give again and cannot be held back; a plugin's tables are out of the console's reach, and the id is what it finds its rows by.
Rejected: the handle kept in the clear, which is the name; the handle freed; telling only the plugins that read the directory, since one that never did may hold a member's id beside data of theirs.
Spec: [rest/erasing-a-member.md](../specs/rest/erasing-a-member.md), "What goes and what stays"; [plugins/events-hooks-and-jobs.md](../specs/plugins/events-hooks-and-jobs.md), "Events, hooks and jobs".

## ADR-0357: What someone outside wrote is removed by their account at the messenger, a part at a time

Someone outside who wrote to an agent account has no row to be erased as (ADR-0352): an administrator removes what the console keeps of them by the id the messenger gives their account, found whole in a text where a name is not.
What names them goes whole, a wake's text and an event of a transcript, sealed; what a member wrote stays.
No index serves such a search, so every wake and event is read, of a month put away too while its tables are in the database, a page a statement and a few seconds a call.
Each call answers what it removed, where the next goes on, and what it did not reach: months moved elsewhere, long texts the store did not hand out; only a whole pass that found nothing and passed over none says that nothing is left.
The id is held to what a writer's is at its messenger, and one that names a conversation, by a wake's key or by a line of the console's own in it, is refused with nothing touched.
The accounts' runners are told first, by a digest, and let go of the writer as they run.
Why: one statement over a long transcript ends at its timeout; a removal cannot be undone, so a slip of the id is refused, not searched for; a machine that holds a message still hands it over after the removal; an object in a colder class holds up no later month.
Rejected: a job of the worker, which keeps the id until it ran; an index over every text, for so rare a search; the id in what a runner is answered.
Spec: [rest/erasing-a-member.md](../specs/rest/erasing-a-member.md), "`POST /api/v1/outsiders/erase`"; [runner/messenger-outsiders.md](../specs/runner/messenger-outsiders.md), "What is kept of a writer, and its removal".

## ADR-0244: Who administers is the database's record, and the operator makes the first with the role `admin`

The administrator's role is on the member's row, kept on the People page by an administrator, and written at a sign-in only where a grant waits for that login.
The first administrator is made by whoever operates the image, with its role `admin`, run as `migrate` is: it grants and takes back the role by login, a person's or an agent account's, never from the last administrator (ADR-0180), and is how an installation whose administrators all left gets one back.
The feed says of such a grant that whoever runs the console did it, and not the console.
A grant to a login nobody has signed in with waits as a listing that carries the role, and the first sign-in with it uses it up.
The role taken from a member who has not signed in yet, by the operator or on the People page, takes a grant that waits with it.
`ADMINS`, a setting given up, is read once, so that an installation that named administrators keeps them.
While nobody who has signed in administers, the `api` role says so at every start and goes on.
Why: a list in the configuration overrides the pages at every sign-in, and a login named there and given up at the provider makes whoever registers it next an administrator; the first has to be made outside the pages, since nobody can sign in to make them.
Rejected: a one-time link or code printed or logged at start, a credential in a log; the first person to sign in made an administrator, since whoever reaches the console first would take it.
Spec: [deploy/README.md](../../deploy/README.md), "The first administrator"; [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles".

## ADR-0242: The Workspace's directory at Google is read with a grant an administrator connects

An administrator connects the directory from the workspace's settings: with the console's own OAuth client an administrator of the Workspace grants the reading of the domain's users at Google, and the answer comes back to the address registered for signing in.
Connecting and letting go are a session's on the console's own pages, never a token's.
The grant is checked before it is kept, sealed, and taken back at Google when it is let go.
The worker reads it as it reads the organization (ADR-0022): whoever is no longer listed as in is taken out, and a reading lets back in only whom a reading took out.
A reading that fails, or lists nobody, changes nothing.
Why: an account suspended or deleted in the Workspace otherwise keeps its sessions and its tokens until an administrator takes it out by hand; the console has an OAuth client at Google already, so an installation that runs connects from its settings.
Rejected: a service account with domain-wide delegation, a key file to keep and a setup outside the console; a setting for the scope or a second client, a redeployment for every installation that runs; letting back in anyone listed again, which would undo an administrator's word.
Spec: [rest/workspace.md](../specs/rest/workspace.md), "`GET /api/v1/workspace/directory`, `POST .../directory/read` and `DELETE .../directory`"; [deploy/README.md](../../deploy/README.md), "Signing in".

## ADR-0243: A reading of who is in that fails for hours is told to the administrators

How the readings of each directory stand is kept in the database, a row for each provider, the organization's as the Workspace's.
After `TELL_FAILING_AFTER_MS` of failures the board records an event by nobody, once for the streak, and the administrators have a notice of it until it is read again (ADR-0404), an agent account too since it may be the only one (ADR-0180).
A grant taken back is said at once, and a domain named with no directory connected once, which an administrator may close.
The workspace's settings show an administrator how each directory stands and what to do.
Why: a reading that fails changes nothing, so that a host that is away never empties the console, but a key revoked or an installation removed then leaves the console vouching for people at sign-in alone, and whoever left stays in for as long as nobody is told.
Rejected: telling at every failed reading, since a host away for an hour would fill the bell; telling those who do not administer, who can do nothing about it; a decision on the board, since it asks for a fix and not a choice.
Spec: [rest/workspace.md](../specs/rest/workspace.md), "`GET /api/v1/workspace/directory`, `POST .../directory/read` and `DELETE .../directory`"; [rest/events-and-notifications.md](../specs/rest/events-and-notifications.md), "`GET` and `PUT /api/v1/notifications/settings`"; [deploy/README.md](../../deploy/README.md), "Signing in".

## ADR-0008: A workspace holds projects, and what a member may see and change is decided per project

A project is the unit of work and of permission: every task, run and decision belongs to one, it is called by a key that never changes, and the REST API nests the board under it.
Sign-in, membership, roles and tokens stay the workspace's; in a project a member is an owner, who configures it, or a member, who works in it, and an administrator owns every project.
A project is open to the workspace, everyone of which is its member, or private to those listed.
Whether a member, or the agent acting for them, may see or change anything in a project is decided on every request from these records, and a project that cannot be confirmed theirs is not found; a plugin's decision alone reaches past its project (ADR-0068).
A project names its own skills address, or reads the organization's.
Why: an organization runs several efforts at once, each with its own people, and a person's agent must be held to the same line as the person.
Rejected: the project as a parameter of flat paths, where a route decides access from the item it finds, after finding it; roles at the workspace only, since a private project would need a second workspace; a read-only role, since a member who should not change a project is not in it;
the project kept in the person's credentials file, where a file in the checkout is shared by everyone who works in it.
Spec: [rest/projects.md](../specs/rest/projects.md), "A project"; [permissions.md](../architecture/permissions.md), "Sign-in and permissions".

## ADR-0045: A project is made by an administrator

An administrator makes a project, on the console's own pages or through their agent with their token, and becomes its owner.
They list another as its owner and may take themselves off it, and the administrators own it by office all the same.
A member is refused whatever the key, so that a key refused as taken is seen only by an administrator, who sees every project.
Why: on a console shared with outside participants, a member who may not see a private project learns that it exists when its key, often a name that says whose it is, is refused as taken; and which projects a workspace has is an administrator's to shape, as its categories and its people are.
Rejected: keys chosen by the server, since a key is what paths and the command say, and people choose it; a project made by anyone and seen by its owner alone until an administrator admits it, two states where one will do.
Spec: [rest/projects.md](../specs/rest/projects.md), "`POST /api/v1/projects`"; [cli/workspace-people-and-projects.md](../specs/cli/workspace-people-and-projects.md), "Commands for teams, projects and members".

## ADR-0193: A project is archived, never deleted: read as before, and written in by nobody

Archiving is a moment kept on the project: everything of the project stays, and a restored project is as it was left.
An administrator archives and restores, a person or an agent account, and an owner does not.
An archived project is out of everything read across projects, and nobody is told or woken of what happens in it; its record is read as before, by its key, by whoever could read it, and its key stays taken.
Nothing is written in it by anyone: a write is refused at a project's routes and again where the board is told of a change, so that one that comes another way is refused too, while what the console does of its own accord goes on.
Why: a workspace otherwise keeps every project it ever had in front of everyone and in what an agent account is briefed of, and the board is the record of what was decided and done.
Rejected: deleting, as a key freed would let old links open another project's work; an owner archiving, who could take a project out of everyone's sight; leaving it writable, since an agent bound to it would work on where nobody looks; archiving by itself after a quiet time, since a quiet project is not an unused one; a state for it, where the moment says since when as well;
hiding its record, since what was decided there is asked about later, which is what it is kept for; an event kind of its own, which breaks the contract an older command reads the feed by.
Spec: [rest/projects.md](../specs/rest/projects.md), "`POST /api/v1/projects/<key>/archive` and `POST /api/v1/projects/<key>/restore`"; [cli/workspace-people-and-projects.md](../specs/cli/workspace-people-and-projects.md), "Commands for teams, projects and members".

## ADR-0035: Who may see whom is decided by one policy, and the workspace keeps its settings

One module of the server holds every rule about who may see whom and what, membership in a project among them.
A query takes its condition from the policy and applies it in SQL, so that a listing, a lookup and a reference agree; a route names its guard and asks nothing of its own; a new rule is a function there with its row in the table test.
The settings a rule depends on, and others everyone shares, such as the day a week begins on, are the workspace's, kept by an administrator and read on every request: the organization's choices, not the operator's.
What the workspace is called is one of them: it stands until whoever runs the console configures another name than they last did, and where the control database keeps it, it is changed there in the same step (ADR-0367); its address stays the operator's.
One of them is who sees whom: a member sees everyone, or those they share a project with, the administrators, their own manager and whoever is below them in the reporting line (ADR-0084).
An owner of a project finds any active member by their exact login or handle, to list them, and is told of one they do not see only what listing them takes: name, picture and kind.
Why: rules spread over queries and routes are forgotten in one route and bypassed through another, and a console shared with outside participants shows a member the people they work with and no one else.
Rejected: the setting in the environment, since the organization's choice would need a redeployment; a name the next start takes back; a lookup by partial login, which reads the whole list a letter at a time; hiding the administrators as well, since someone must be there to turn to.
Spec: [permissions.md](../architecture/permissions.md), "Sign-in and permissions"; [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/people?login=`"; [rest/workspace.md](../specs/rest/workspace.md), "`PATCH /api/v1/workspace`".

## ADR-0069: The directory keeps a work email, read by an administrator, the member and a plugin allowed to

The directory keeps one work email for a member, unique in the workspace, or none until it is known.
It is the address Google verified at sign-in, written again at each, and otherwise an administrator's word; a member who does not administer writes none, their own included.
An administrator, the member themselves and a plugin with the capability for it, which an administrator consents to, read it; everywhere else a member is named without it, and the feed says that an address changed, never what it is.
Why: a plugin that carries the console's messages to a messenger must know which account there is whose, and only an address somebody vouched for is good for matching; a login is an address at Google and a handle at a git host; and an address is personal, which a feed everyone reads must not carry.
Rejected: a member writing their own address, which nothing vouches for; reading a git host's addresses at sign-in, several to an account, none clearly the work one, under a scope the sign-in does not ask for.
Spec: [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/people?login=`" and "`PATCH /api/v1/people/<id>`"; [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities".

## ADR-0073, ADR-0074: A team is a name and its members, called by a key that never changes

A team is a key, a name and its members, and nothing else: a member is in any number of teams, and there is no head and no team above a team.
It is a unit to call people by, read under the visibility the people are read under, and a unit to grant a plugin's role to, a grant that follows the membership.
It is no member of a project and no owner of work, and an administrator keeps it as they keep the directory: a plugin changes none.
The key has the shape of a project's key, is given when the team is made and is what everything calls the team by, while a rename changes the name alone; no team and no project of a workspace share a key, each checked against the other under the workspace's row.
Why: plugins cannot share code, so a grouping several of them need has to be the console's; an organization chart says twice what the reporting line says once, and a team that owns work is a third kind of principal where the board has two; a name changes, an id says nothing to its reader, and what calls a team or a project by its key must never have to guess which is meant.
Open: listing a team in a project, so that its members come and go with it, a task given to a team as a whole, and a plugin that lets someone else keep the teams.
Spec: [rest/people-and-teams.md](../specs/rest/people-and-teams.md), "`GET /api/v1/teams`"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants".
