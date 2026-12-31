# Several workspaces in one deployment

For whoever serves more than one organization from one installation: how several workspaces are set up beside each other, what keeps them apart, and the words and the pages they are looked after with.
A workspace is a console of its own, with its own people, board and files, at an address and in a database of its own ([ADR-0363](../docs/adr/workspaces.md), [ADR-0364](../docs/adr/workspaces.md)).
A deployment that names `DATABASE_URL` is one console, and nothing here concerns it; [README.md](README.md) is the contract of either.
The smallest install is one too: its [`compose.yaml`](compose.yaml) names `DATABASE_URL` itself, and a process that is given both is refused at its start.
Several workspaces run where you start the roles yourself ([What a platform must provide](README.md#what-a-platform-must-provide)).

## Setting one up

1. **A database server and a user on it.**
   PostgreSQL 18, and a user that may make databases and roles and is no superuser ([the database server](#the-database-server)).
   Where the server's first user is a superuser, that user runs this once:

   ```sql
   CREATE ROLE console_control LOGIN CREATEROLE CREATEDB PASSWORD '<password>';
   CREATE DATABASE console_control OWNER console_control;
   ```
2. **The settings**, the same for every role ([Environment contract](README.md#environment-contract)).
   `CONTROL_DATABASE_URL` names that user and that database, in place of `DATABASE_URL`.
   `PUBLIC_URL` is the front door, where people sign in, and no workspace's address.
   `AUTH_SECRET` seals what opens each workspace's database: keep it apart from the backups of the server.
   At least one provider to sign in through, registered once with the front door's callback ([Signing in](README.md#signing-in)).
   `WORKSPACE_HOST_PATTERN` makes each workspace's address of its short name, as `{label}.console.example.com`, and lets you invite somebody to make their own.
   `ADMINS`, the organization's app at the git host (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_ORG`) and `GOOGLE_WORKSPACE_DOMAIN` stop the process at boot, and so do `DATABASE_POOL_MAX` and `WORKSPACE_NAME`, which are of one console.
   Who is in a workspace is listed in it, so that no setting of the deployment lets anyone into all of them.
   With a bucket, each workspace's files lie in a folder of their own under `S3_KEY_PREFIX`: the keys may list, read, write and delete under the whole of it, since a workspace that is deleted takes its files along ([The bucket](README.md#the-bucket)).
3. **The names and the way in.**
   A name in DNS and in the certificate for the front door and for each workspace, a wildcard where the pattern makes them, at the scheme and the port of `PUBLIC_URL`; and a proxy that passes the client's `Host` on unchanged ([Behind a reverse proxy](README.md#behind-a-reverse-proxy)).
4. **The roles**: `migrate` once, then `api` and `worker`, and `runner` where agent accounts are to run at the console ([Agent accounts at the console](README.md#agent-accounts-at-the-console)).
5. **An operator and the first workspace.**
   `admin operator grant <login>` lets a login into [the operator's pages](#the-operators-pages), at `PUBLIC_URL/operator`, where a workspace is made and somebody is invited to make one; `admin workspace new acme <login> --name "Acme"` makes one from the image ([how](#the-words-of-admin-workspace)), with `<login>` as its first administrator.
6. **`admin workspace check`** reads back from the server what keeps each workspace apart, and ends with `0` where all of it holds.
   Run it after every change of the server, and by a schedule of your own.

From there on each workspace is like any console to whoever is in it: its administrators let people in, connect agents and turn plugins on, and an agent account signs in at the workspace's own address, on a machine or at the console.
What a workspace may hold and take is bounded by a set you name ([What a workspace may hold](README.md#what-a-workspace-may-hold), [How much of a process a workspace may take](README.md#how-much-of-a-process-a-workspace-may-take)).
A workspace that leaves, and a console that comes in, are in [moving.md](moving.md); a backup of the server holds the control database and every workspace's, and is good only together with `AUTH_SECRET`.

## What keeps them apart

Every workspace is a console of its own, with its own people, board, files and secret; what they share is the image, the server and the control database.

### The control database

It is named in place of `DATABASE_URL`, never beside it.
Its address names one host, a user and a password before it and a database after it (`postgres://user:password@host:5432/database`).
Several hosts, or `host` (a socket's path is given so), `hostaddr`, `port`, `user`, `password`, `dbname` or `service` among its parameters, are refused at boot: the console makes each workspace's own address from this one, and signs in to a workspace's database as that workspace's user alone.
Any other parameter is the database driver's to read or to ignore, as it ignores `database`.
It keeps which workspaces there are, the host each answers at, and, sealed under `AUTH_SECRET`, what opens each one's own database; and the record of what the operator did.
It keeps nobody's token and nothing a workspace holds: those are in the workspace's database.
Of people it keeps these:
- Of whoever operates the deployment, the login, its provider and that provider's id for the account, for good, since the record names who did what; and while they are signed in, twelve hours at most, the hash of what their browser holds.
- Which account signs in to which workspace, by the provider and its id for the account, until the `worker` next looks at the workspace once they are out of it, or until the workspace is deleted.
- Of an invitation made for one login, that login, until the invitation is used, taken back or over; and of one that was used, the provider's id for the account that used it, until that account signs in to the workspace it made, or the workspace is deleted.
  What an operator noted on an invitation, which may name somebody, stays until that workspace is deleted.
  The row goes a month after the invitation's end, with whatever is left in it.

### A database and a user a workspace

Each workspace has both at the control database's server, under one name drawn at random (`cw_` and sixteen digits), which says nothing of whose it is.
The database is its user's alone: every other user of the server is refused at it, another workspace's among them, and so is each workspace's user at the control database.
It is copied from `template0`: nothing a user left in `template1` or the maintenance database, which every user of a server may open, comes into it.
The control database's user owns it, so that a workspace's user lets nobody in, not even at its own.
A workspace's user makes neither databases nor users; one made by a build before this rule may, and `admin workspace check` names it with the statement that takes that away.

### The database server

It is PostgreSQL 18, as one console's is.
What keeps the workspaces apart asks for 16 or later, and an older server is refused: there, a user that may make roles, as the control database's must, may give itself any role of the server.
The control database's user may make databases and roles, and needs no more.
A superuser, or a user that may become one through a role it is a member of, is refused, by `migrate` before it writes anything and by `admin workspace new`, and named by `admin workspace check`: what every process of the console signs in with would be the whole server's.
What else it holds, as a managed server's first user does (replication, no row security, a role the server predefines), is refused nowhere, and said by the check as something to know.
Where the server's first user is a superuser, as that of PostgreSQL's own image is, it makes that user once ([Setting one up](#setting-one-up)).
It owns the control database, or its owner closes that database to the other users once; `admin workspace new` says the statements to run where it is open.

### What one server does not keep apart

It is who gets in at a database's door, and when.
Any user of a PostgreSQL server may hold or ask for the lock on any of its databases, by name: with a setting of its own there, changed in a transaction that is left open, or with a `DROP DATABASE`, which is refused only once it has the lock.
While it waits, nobody new connects to that database, be it another workspace's or the control database, and no right the server knows takes that away; at `template0`, which every workspace's database is copied from, it keeps each deployment at that server from making one.
Only the console's own processes sign in as a workspace's user, and they do nothing of the kind: it takes a user whose password got out.
`admin workspace check` looks for whoever stands there before it signs in to any workspace, by the lock and whatever the user is called, signs in to none whose database is held, and names each with the statements that end its sessions and who runs them.
The control database's user runs them for every user it made: a workspace's, at its own database's door too, and one that stayed of a workspace that is gone.
`ALTER ROLE "<user>" NOLOGIN;` after them, and then the same statements once more, keeps a workspace's from coming back, and its workspace from being served, until `LOGIN` is given again: before them it may wait for one of those very sessions, which holds its user while a change of its own password is open.
Anyone else is named as somebody at the server, with the statement a superuser runs, or the control database's user where it is a member of `pg_signal_backend`, as a managed server's first user may be.
Where you have neither, whoever that user belongs to ends its sessions: another deployment's own check says what its control database's user runs.
`migrate`, `admin workspace new`, `adopt` and `delete` say the same of whoever they waited for in vain at a door.
A server that keeps prepared transactions (`max_prepared_transactions` above `0`, which the console has no use for) lets one hold a lock with no session left; it is said as one.
Where the database is the control database itself, no `admin workspace` word gets in.
Run the same as the control database's user, connected to `postgres`, or to any other database that lets it in, a workspace's among them, which it owns: this says who stands there,
`SELECT a.usename, a.pid, d.datname FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid JOIN pg_database d ON d.oid = l.objid WHERE l.locktype = 'object' AND l.classid = 'pg_database'::regclass;`
and these end it, in one transaction, so that nothing stays lent where the session ends before the last: `BEGIN;`, `GRANT "<user>" TO CURRENT_USER WITH INHERIT TRUE, SET FALSE;`, `SELECT pg_terminate_backend(<pid>);` for each, `REVOKE "<user>" FROM CURRENT_USER;` and `COMMIT;`.
A workspace that has to be kept from that too is one to run as a console of its own ([moving.md](moving.md)).

## The roles over every workspace

Each role is given the settings the `api` is given, and works over every workspace in one deployment ([ADR-0369](../docs/adr/workspaces.md)).

### `migrate`, and a rollout

**`migrate`** brings the control database to the build's schema and closes it to every other user of the server, then brings every workspace to the build's schema, four at a time, a suspended one too ([ADR-0369](../docs/adr/workspaces.md)).
It logs `workspace migrated` for each, with the schema it is at (`latest`) and, where this run brought it there, the one it was at (`from`), and ends with `workspaces migrated`.
One it could not migrate is left behind while the others go on: it logs `workspace left behind` with the workspace's short name (`slug`) and `why`, ends with `workspaces left behind`, whose `behind` names each, and exits with `1`.
`why` is what the database said, with who stands at its door where it let nobody in, that another run held the workspace's migrations' lock, or that what the control database keeps sealed of the workspace does not open under `AUTH_SECRET`.
Where that workspace's database answers, the run writes the schema it holds into the registry, so that `admin workspace list` says of it what `admin workspace check` says.
Mend what the line says and run `migrate` again: it goes on with what is left, and does nothing where nothing is.
A workspace half made is not migrated, and is said as a warning, whose `finish` is the command that finishes it, whole but for the login.
`migrate reseal` reads what the control database keeps sealed when `AUTH_SECRET` is rotated ([Rotating the secret](README.md#rotating-the-secret)).

**A rollout** is one console's: `migrate` with the new image first, then the roles that serve.
From the moment `migrate` begins, its image alone makes a workspace, so that none is made at a schema the rollout has passed.
`admin workspace new` from the image before is refused, and says to make the workspace with the image `migrate` last ran with; from a newer image whose `migrate` has not run, it says to run that first.
The version only moves forward: `migrate` of an image older than the one that rolled out last migrates no workspace and writes nothing.
What a run writes of a workspace is what that workspace's database holds, read while the run holds the lock of its migrations: an older image's run that was under way as the later one's began says nothing of a workspace the later one reached first.
It logs `the deployment's workspaces are at a later image's schema` as a warning and ends with `0`, as `migrate` of one console does over a database that is ahead.

### `api`

**The `api`** serves every workspace from one process, each at its own host: a request is its `Host`'s, and no path, cookie or token says otherwise ([ADR-0361](../docs/adr/workspaces.md)).
Each workspace's host is a name of its own in DNS and in the certificate, at the same scheme and port as `PUBLIC_URL`, which is a name and never an address in numbers; `PUBLIC_URL` itself is the front door, where people sign in.
A proxy in front passes the client's `Host` on unchanged: `X-Forwarded-Host` is not read, whoever sends it, so that no client chooses a workspace past what the proxy holds by name ([Behind a reverse proxy](README.md#behind-a-reverse-proxy)).
Behind one that sends a name of its own, every address, the front door's too, answers `404` with `There is nothing at this path.`, while the probes are answered and the `api` is ready.
A name that is no workspace's, and a workspace being made, is answered `404`; one that cannot be served, `503` with `Retry-After`, and why is in the log by the workspace's id.
A browser is shown a page that says so, with a way to the list at the front door; a program is told where that list is, as `workspacesUrl`.

**The probes** `/healthz` and `/readyz` are answered at any host and open no workspace.
The `api` listens before the control database answers, and is ready once it has read which workspaces there are, which needs `migrate` to have run; from then on it serves who is signed in while the control database is away.

### `worker`

**`worker`** does the worker's work for every workspace, from one process or several; with `WORKER_IN_PROCESS=true` the `api` does it itself, as here, from when it is ready.
A workspace that was used in the last ten minutes is awake: its jobs run by their own timers, as one console's do, and start at once when it is used again.
A quiet one holds no connection: every five minutes each quiet workspace gets one pass of every job, four at a time, and its pool is closed after it.
The hooks and jobs of its plugins get a pass after that one, four workspaces at a time too, so that a plugin at work for minutes keeps no other job waiting.
A process runs the jobs of `WORKSPACES_AWAKE_AT_MOST` workspaces at once: one that wakes past that takes no other's place, and gets the quiet ones' pass until there is room, which is said with every such pass as a warning (`passedOver` says how many).
A workspace that is half made or being taken away gets no job.
One that is suspended gets a pass of two things alone, as often as a quiet one: the erasure of a member that was begun goes on, and the front door is told who belongs to it.
One that is closed gets the same until no such erasure is left in it, and none from then on: it costs what it takes at the database server and in the bucket, and no process keeps anything of it.
Before every start and every pass it asks the workspace's own database what the `api` asks before it serves one, whatever the registry says of it:
one that does not answer, one behind this build's schema, and one that is not held apart from the others get no job until that is mended, and neither does one whose sealed values do not open.
Each is said once, `no job runs for a workspace` with `why`: the first two as a warning, the others as an error.
One workspace whose database is away or whose jobs fail keeps no other waiting.
It logs `worker running over the workspaces` at its start, `workspace awake: its jobs run` and `workspace's jobs stopped` as each comes and goes, with the workspace's short name (`slug`) on every line of its jobs.

### What a process keeps of a workspace

It is opened when someone asks something of it and closed `WORKSPACE_IDLE_SECONDS` after the last request or open stream: `WORKSPACE_POOL_MAX` connections to its database and one that listens.
A process keeps `WORKSPACES_AWAKE_AT_MOST` workspaces open at once and never more, and closes the one unused the longest for another.
Beside those it looks at workspaces it could not open, whether they can be opened now: up to four more connections, one a workspace.
One that is only listened to, by a page, by a runner or by an agent that waits for a person's decision, counts as in use until it has been open a minute; past that it may be closed for another, and they connect and ask again, after those that were not cut for the next three minutes.
A request counts until its answer has been taken, and for a minute at most while its client takes none of it.
While its workspace waits for a place, a page keeps what it shows and says in a project that it is reconnecting; what a person does on it waits five seconds and is refused, "This workspace cannot be reached for now", and so is the page where it is opened anew.
With twice as many pages open as places, a page is connected about half of the time, and no longest time away is promised: give the process as many places as workspaces have a page open or an agent at work at once.
Where every one is in use, another workspace waits five seconds and is then answered `503` with `retry-after`, and the log warns once a minute, "more workspaces are in use at once than this process keeps", with `open` and `waiting`: where that comes back minute after minute, give the process more, or run another process.
A process holds a thousand streams for each workspace (`MAX_STREAMS`) and counts no further across them: what it may hold in all is that for as many as it keeps open.
A process that does the worker's work holds up to four connections to the database of each workspace whose jobs it runs, and four more where `PLUGINS_DIR` is set, for a moment, where a workspace wakes while its plugins' pass runs; an `api` that does it (`WORKER_IN_PROCESS`) holds them beside those it serves with.
Every process of the deployment holds its own, and what all of them may hold at one workspace's database stays within `WORKSPACE_CONNECTION_LIMIT`.
That is (`WORKSPACE_POOL_MAX` + 1) for each `api`, 4 for each process that does the worker's work, 8 where `PLUGINS_DIR` is set, 4 for the `runner`, of which one works at a time, and 2 for one `migrate`, `verify` or `admin` beside them.
Two `api`, one `worker` with plugins and the `runner` at the defaults hold 2 × (4 + 1) + 8 + 4 + 2, 24 of 50, and 42 while a rollout has the new `api` and `worker` up before the old ones end.
A rollout that starts the new processes before the old ones end counts both, and so does a workspace whose row changed, whose new connections open while the last requests of the old ones finish.
A process by itself that would hold more than the limit is refused at its start, with the sum.
The workspaces in use at once times what each holds, and the four looks of each `api`, stay under what the server takes.

## Signing in

It goes through the front door, the origin of `PUBLIC_URL` ([ADR-0362](../docs/adr/workspaces.md)): the callback address registered at each provider is `PUBLIC_URL/auth/<provider>/callback`, as one console's is ([Signing in](README.md#signing-in)), and a workspace made later needs nothing registered.
A workspace's pages send a person there and take them back with a proof that is read once and is good for a minute; the session that follows is that workspace's alone.
The proof is good only by a row the front door has written in that workspace's database once the provider said who signed in, and the workspace deletes the row as it reads the proof: `AUTH_SECRET` by itself signs nobody in, whoever holds it, and neither does the secret it replaced.
The provider's app lets any account of the provider authorize, not those of the operator's organization alone: who is in a workspace is listed in it.
The command signs in at a workspace's own origin, as at one console.
A suspended workspace still lets in whoever has signed in to it before: they read it, and nothing in it is changed, what it says of them included.
No agent is woken there, and none is handed a secret it keeps there: what an agent may still do elsewhere is ended where its credentials were made.
Nobody signs in to it for the first time while it is suspended, listed or not, and the page says so.
A closed one is opened by nobody: its address says that it is closed, and whom to ask.

## Plugins

They are the operator's to choose and each workspace's to turn on ([ADR-0372](../docs/adr/workspaces.md)): `PLUGINS_DIR` names what the image carries, as for one console ([Plugins in the image](README.md#plugins-in-the-image)), and the administrators of a workspace consent, configure and disable for their workspace alone.
A plugin's host works for one workspace and is started as the plugin is called, about 50 MiB each beside what its thread holds.
A process has `WORKSPACES_PLUGIN_HOSTS_AT_MOST` of them up at once and ends the one unused the longest for the next: the container's memory leaves room for that many, each with up to `PLUGIN_MEMORY_MB_AT_MOST`.
A workspace whose plugins find every host at work is told that as many plugins are at work as the deployment runs at once: where people read that, or the log says `a plugin job waits for the next pass` again and again, raise the bound.
A plugin that asks `storage:sql` has a schema in the workspace's database and a user named after that database, made by the control database's user, with four connections of its own beside `WORKSPACE_CONNECTION_LIMIT`, which the server's count leaves room for.
`admin workspace check` reads such a user back with the rest, and it goes with the workspace.
A workspace whose database is kept at another server has no `storage:sql`.
`migrate` upgrades the plugins of each workspace after its schema: `plugin upgrades applied` with the workspace's `slug` is an error where a plugin was left behind its code, which holds up neither the rollout nor another workspace, and the last line sums them up (`pluginUpgrades`).
A plugin a workspace has on and this image does not take is a warning of its own there, `an enabled plugin will not run after this`, with the workspace's `slug`.

## The words of `admin workspace`

Run each of these with the settings the `api` runs with: the secret that seals what the control database keeps is among them.
What [the operator's pages](#the-operators-pages) do from a browser is the same work, and both write what was done to one record.
They are words of the image's role `admin` ([The image](README.md#the-image)): `docker run --rm --env-file .env skillcdn-console admin workspace check`.

### Making one

**`admin workspace new <slug> <login> [--name <name>] [--host <host>]`** makes a workspace: its database and user, the schema, and `<login>` listed as its first administrator.
Its host is its own: `PUBLIC_URL`'s host is the deployment's front door, and no workspace's, so a workspace asked for there is refused, and `admin workspace check` names one found there after `PUBLIC_URL` was changed.
Give the workspaces a domain that holds none of your own services: a name under it that has a DNS record of its own leads there and never to the console, so that a workspace made at such a name is served to nobody, and whoever is invited to make one may choose any name that is free here.
Every right is read back from the server before the workspace is said made; one that stopped halfway is `making`, served to nobody, and the same words again finish it.
Finished under another login than the run before named, it lists that one alone: whoever the run before listed is listed no more, and the answer says so.
One making runs at a time in a deployment: a second waits for the first to end, two minutes at most, and answers for what it then finds, so that a workspace that is made is never said half made.
One that waited in vain has begun nothing: it names the process at the database that holds on, and leaves no line in the operator's record.
A run whose machine left the network holds nobody up for long: the server lets go of it within about a minute, and what it goes on with once it is back changes nobody another run let in.

### Looking at them

**`admin workspace list`** says which workspaces there are, each with its database, whose name is its user's too, and **`admin workspace check`** reads back, for each, what keeps it from the others, and says what does not hold; it ends with `1` then.
Who is let in at each database is read from the database itself, so that a user the console did not make, let in at a workspace's database or at the control database, is named as another workspace's is; and so is whoever may act as a workspace's user or as the control database's.
The control database's user is among them: it administers the workspaces' users, and where it still holds what one of them holds, as a statement of a mend that was run by itself leaves it, the check says so with what takes that back.
A workspace whose database lets anyone else in, as one put back from a copy may, is served to nobody until that is mended, while the others are served beside it: the log names its database in an error, and the check names it whatever the workspace is doing.
Its log says at once what it reads, and names a workspace whose database takes more than two seconds to let its user in.
One whose user was not let in is said with the server's own reason, or, where the server said nothing for fifteen seconds, with that.
A line of what does not hold names the workspace and its database, and ends with the statements that mend it, where any do.
Statements that belong together are one transaction, from `begin` to `commit`: run them all in one session, and one that is cut off leaves nothing done.
Run them as the user the line says, connected to the database it says; where it says neither, as the control database's user, or as a superuser where the server refuses that one.
A role given to another is taken back with the statement as it stands: it names who gave it, and without that name the server only warns, and takes nothing back.

### Bounds

**`admin workspace limits <slug>`** says what a workspace is held to ([What a workspace may hold](README.md#what-a-workspace-may-hold)), and with flags changes it.
`--set <name>` puts it in a set the setting names, `none` for `default`; a name the setting does not hold is refused, with the names it holds.
`--limit <bound>=<number>`, once for each bound, gives it bounds of its own over its set's, and adds to those it has; `--clear` takes them away first, and their end with them.
`--until <day>` ends them at the end of that day by the universal clock, as `2027-03-31`, or at a moment as ISO 8601 writes one; `none` holds them without end, which is how they are held unless said.
Bounds that ended are over: one given after their end stands alone, and without an end where none is said with it.
A bound the row keeps and this image does not read, one a later image wrote or one over what the package allows, holds nothing and leaves the others as they are; `limits`, `list` and `check` name it.
A process reads a change within a minute, as it reads every change of the registry; bounds of its own that end, end by the clock in a process that never reads the row again.
A workspace whose row names a set the setting holds no more is held to `default` and never refused: `admin workspace check` says it under `to know:`, and `admin workspace list` names the set of a workspace that is in one.
Each change is written to the operator's record with what the workspace was held to before, and what after.

### Suspending one, and closing it

**`admin workspace suspend <slug>`** keeps a workspace as it is: whoever is in it reads it, nothing in it is changed, no agent is woken and no job runs, once every process has read the registry again, within a minute.
One thing goes on in it: a member whose erasure was begun is erased ([ADR-0352](../docs/adr/workspace.md)), and is taken off the front door's list of who belongs to it.
**`admin workspace close <slug>`** is for one nobody uses any more: it is opened by nobody, and whoever asks for its address, its people, their agents and a runner alike, is answered that it is closed (`403 workspace.closed`).
Everything stays where it is, its database, its files, its short name and its host, and nothing in it is written but by an erasure that was begun.
A rollout brings it along, as it does a suspended one, so that it opens whole whenever that is.
**`admin workspace resume <slug>`** serves it again, from either, as it was.
A closed one is suspended with the first word, where its people are to come and fetch what is theirs before it goes.
Said of one that stands so already, each changes nothing and ends with `0`.
`admin workspace list` and `check` say since when one is closed, and from which day on it may be deleted.

**Its time stands still** from the first of the two words until it is served again ([ADR-0407](../docs/adr/workspace.md)), however long that is.
`resume` takes that time out of its dates in one step, in the workspace's own database, before anything of it is served, by the word and by the page alike:

- A sign-in and a token that were good have the time they had left, a person's and an agent account's.
  What had run out before it was suspended or closed stays so, and so does what was signed out or revoked, before or meanwhile.
  One whose day comes while it is suspended is refused from then on, until the workspace is served again: a token that is to be good no more is revoked, and not left to run out.
- A run that was open is ended for its silence once what was left of `RUN_ENDED_AFTER_HOURS` is over, and every runner has its five minutes from the opening to say that it is there: nobody is told of silent agents because it was closed.
  An agent account's session that was open is recorded on, in the month of the transcript it began in: that month is not put away for the time nothing could be heard of it.
- A member who waits to be erased has the days that were left of the seven. Nobody's erasure is begun meanwhile, since nobody could call it off; one that was begun goes on.

So the workspace's database has to answer, at this build's schema, for one to be served again.
Where it does not, or where what its row keeps sealed does not open, the word says which, ends with `1` and leaves everything as it stood; the page says that the workspace cannot be reached.
Cut off half way, it is said again, and takes out what is left of the time and no more.
Said while somebody else's word for the same workspace still waits for that database, it answers that the workspace is being opened already, changes nothing and ends with `1`, and the page says the same.

What does not move is what goes by the calendar, or is kept elsewhere:

- what a plugin keeps for a time: its records past the `retention` of their collection, and its events past ninety days, are deleted at the first pass after the opening, as those are of a workspace that was served all along;
- how far back what an agent account did and was sent is read through the console, seven days and an administrator thirty, and the day a month of ended sessions is put away: after a longer closing the last days before it are read in the database alone;
- due days, a schedule, the wakes an agent set itself, the day a secret is said to end, and the days after which a done task, a notification or a past sign-in is put away;
- an invitation, a code, a secret on offer and a connection half made, which are good for minutes or days: they are made again;
- a product's own sign-in, and what is left of its limits;
- the cookie of a browser, which the browser itself lets go `SESSION_TTL_DAYS` after the console was last used with it while it was served: people sign in again where that day has passed meanwhile, and agent accounts and the command do not.

One that an image from before 0.9 suspended, as in the middle of a rollout, has no moment written from which to count: it is served again with its dates as they are, and the word says so.

### Copying one out

**`admin workspace export <slug> --to <file>`** says how a workspace is copied out, so that whoever leaves runs it as a console of their own with everything in it, and writes its secret, which no copy carries and nothing else says, to a file only its owner reads.
With files in a bucket it lists beside that file, in `<file>.keys`, which objects are the workspace's: those are copied and no other, since other workspaces' files may lie under the same prefix.
[moving.md](moving.md) has the steps in order, and what a copy does not hold.
Where a plugin keeps rows there under row security, it says the statements a copy needs before it and after it.
Where the files are objects and the erasure of a member goes on, which takes some of them away, it says to wait for its end.
It changes nothing, reads nothing the workspace holds but the names of its files, whether such an erasure goes on and what its database's catalogue says of such tables, and works on one that is suspended or closed.
A file is there once it is whole, and none is written over; a run that failed leaves nothing in the way of the next.

### Taking a console in

**`admin workspace adopt <slug> --host <host> [--name <name>] [--files <prefix>]`** takes a single console in as a workspace, its database where it is, at the control database's server, and its files where they lie ([ADR-0370](../docs/adr/workspaces.md)).
Whoever is in it stays in and signed in, the tokens and the agent accounts' sign-ins go on, and what it keeps sealed is sealed again under a secret of its own.
The address of its database and the secret it ran with are read from the environment of that one run (`ADOPT_DATABASE_URL`, `ADOPT_AUTH_SECRET`), and are neither said nor written down.
An address that signs in as a role with more than a console's own needs is refused before it signs in, since what was left in the database could run with it: a superuser, one that may make roles, or a member of either.
Every file it names is looked for in the bucket where the console's are to be, which its keys must be able to list, and where any is not there it is refused with how many of which kind.
They are copied there first; how many were lost before, and stay so, is said with `--missing`, as `--unopened` says it of sealed values.
What the control database's role was lent for it is taken back by whoever lent it, and `admin workspace check` names it until then.
[moving.md](moving.md) has the steps, what is refused beforehand, and what an adoption changes.
One that stopped halfway is served to nobody, and the same words again finish it.

### Deleting one

**`admin workspace delete <slug> --confirm <slug>`** takes a closed workspace away with all it holds, and is not undone; the short name is said twice, or nothing happens ([ADR-0370](../docs/adr/workspaces.md)).
It is for one that has been closed for thirty days: before that it says from which day on, and with `--now` beside the name said twice it goes at once.
One that is served or suspended is refused whatever is said with it, and closed first; one that was never made whole, which held nobody's work, needs neither.
Nothing deletes a workspace by itself, however long it has been closed, and no page does.
It is of the workspace called so as the words are run: one that took the short name while they waited for another making or deletion is left alone, and the words say so.
Its address is nobody's from the first step on; then the sessions of its roles end, in whatever database of the server they stand, the roles are shut for good, and its database, its roles, its files in the bucket and its row go, in that order.
With a bucket it takes about two minutes: none is begun once the database is gone, and one that was begun before is looked for again once the bucket must have taken it.
One that was still being taken in goes without the files its console had, which stay where they lie for the console that is put back from its backup, and it says where that is.
A role whose sessions come back while something keeps it from being shut has them ended three times.
Then the words name the sessions that are there, or, with none, the transaction it prepared to be ended later and the statement that ends one, or say that somebody else's change of it has not ended.
What it cannot take away it says, and ends with `1`: mend what it names and run the same words again, as after a run that was stopped, until it says the workspace deleted.
A role is the one thing that may stay: PostgreSQL drops none that something still names, and any user of the server, another workspace's among them, may name any other in a grant on a table of its own.
It then stands with no password, no right on any database and nobody acting as it, and no other workspace is given its name.
The words say in which database it is named and the statement that ends that, as `admin workspace check` does from then on, and each later deletion drops it once nothing names it.
One connection anywhere at the server that has begun to sign in and not ended it holds up every drop of a database there, until the server ends it (`authentication_timeout`, a minute unless you set it): the step waits longer than that, and its log says what for.
A session in its database that is a superuser's, a person's at a terminal or a backup under way, is not the control database's role's to end: the step waits five seconds for it to leave, and then says so with the statement that ends it.
Until then `admin workspace list` and `check` say it is being taken away, and what is left of it.
- **What is left** is the operator's record, which nothing rewrites: one line of the deletion with the workspace's id and the moment, and the lines before it, which hold its short name and its host.
  The row of the invitation it was made by stays too, until a month after the invitation's end, as the hash of its link and the workspace's id, with nobody's login or account and without its note.
  The console reaches nothing else: the backups you keep of the server and of the bucket, a bucket's older versions of an object where it keeps versions, and a log you send elsewhere hold what they held until you let them go.

### Turning a workspace's secret

It seals what its database keeps, and is rotated by itself, `AUTH_SECRET` staying as it is, in three steps and in this order.
`admin workspace rotate <slug>` turns it: a new secret is drawn, and the one it had is kept beside it, so that every value still opens.
A minute later, once every process has read the registry again, `migrate reseal --workspace <slug>` seals the workspace's values again under the new secret, and logs `sealed again` with `left` as it does for one console ([Rotating the secret](README.md#rotating-the-secret)).
`admin workspace rotate <slug> --forget` ends the rotation: the secret before is kept no more.
A value sealed under a secret that is forgotten opens under nothing, so the word keeps that secret wherever it cannot show that nobody writes under it.
It refuses for five minutes after the turn, whatever is asked: a process the control database answers reads the turn within half a minute.
Then it seals again, itself, what the secret before still opens, and where that was anything it says how many and keeps the secret: run it again a few minutes later, and it forgets once a sealing finds none.
What it cannot know is a process that has not read the control database since the turn: one the control database does not answer goes on with what it read, and seals under the secret before for as long.
See that every process of the deployment reaches the control database, or restart it, before these words.
`migrate reseal --workspace` and `--forget` ask the workspace's database for its schema first: one behind the image's is refused with what to run, before a value is read, and its secret before is kept.
What any of the three refuses is in the operator's record too, and no other workspace's secret or value is read by any of them.

### The words of one console, over one workspace

**`admin list`, `admin grant <login>` and `admin revoke <login>`** keep who administers the workspace `--workspace <slug>` names ([The first administrator](README.md#the-first-administrator)), and are a usage error without it.
Each is written to the operator's record with the workspace, and without the login.

**`verify --workspace <slug> [<month>...]`** checks the transcript of the workspace named, as `verify` checks one console's; without the name it is a usage error (`64`).

## The operator's pages

The same work from a browser, at `PUBLIC_URL/operator` ([ADR-0367](../docs/adr/workspaces.md)).
They are served from the image's own build (`front.html` in `WEB_ROOT`); an image whose `WEB_ROOT` is a console of the organization's own, built without them, signs people in at the front door as before, shows no page there, and says so in the log at its start.

- **`admin operator grant <login>`** lets a login operate the deployment, one at the git host or an address at Google; **`admin operator revoke <login>`** takes it back and ends their sign-in at once, and **`admin operator list`** says who may.
  No page grants it.
  Here, as wherever a login is named from a page or at the server, one at a provider the deployment signs nobody in through is refused.
  Grant a login its owner holds already: whoever first signs in with it is bound to the grant, and nobody after them who takes the login.
- **Signing in** is at the front door, for twelve hours, and is no sign-in to any workspace: an operator is a member only where a workspace lists them.
- **Looking:** each workspace with its address, how it stands, what it holds against its limits, how far its database is, the versions its agent accounts' runners run from, what goes wrong in it by kind and in numbers, and when it was last used.
  Nothing anybody wrote in a workspace is shown there, nor who its people are; opening the page is not counted as using the workspace.
- **Making** a workspace asks for a name, a short name, an address where `WORKSPACE_HOST_PATTERN` makes none, and the login of its first administrator; it goes on in the `api` process whether or not the page stays open.
  One that stopped says at which step and why, and is gone on with from the same page, or with `admin workspace new`.
  Asked for while another workspace is made or deleted, it waits ten seconds for that and then says to try again in a minute or two.
  However many are asked for at once, a process waits for its turn on one connection to the control database.
  A console that is being taken in (`admin workspace adopt`) is shown with the words that go on with it at the server, which no page does.
  A stop of the process waits for a making under way within `SHUTDOWN_GRACE_SECONDS`, and one cut off is half made, as an interrupted word leaves it: its sessions at the database server end with the process.
- **Changing** a workspace: what it is called, which its administrators change too; its set of limits and its own, until a day or without end; its address, which its people then sign in at again; and an administrator named by login, where nobody who administers it can get in.
  A change is made to what the page showed, and refused where a colleague changed that meanwhile; the page then reads it again.
  An operator who is to do something in a workspace that only its administrators do names themselves so, which is on the record as any other.
  Of its own limits the page changes those of projects, people, agent accounts, files and plugins, and names the others it has, which `admin workspace limits` changes.
- **Erasing a member at once**, without the seven days in which it can be called off, is done in the workspace, on its People page or with `console person erase <member> --for-good --now`, by an administrator of it who operates the deployment too ([Erasing a member](../docs/specs/rest/erasing-a-member.md)).
  An operator who does not administer it names themselves an administrator first, as above, and takes the role back in the workspace afterwards.
  They sign in to it with the account they sign in to these pages with, and have done so here once.
  A sign-in that an administrator made for an agent account, for an environment, does not have it, though the account operates the deployment.
- **Suspending** a workspace, **closing** it and serving it again do what `admin workspace suspend`, `close` and `resume` do.
  Closing asks for the short name typed again; one press opens it again, with everything as it was.
  Each is of the workspace the page showed, as it stood there: where it was closed or served again meanwhile, nothing changes and the page says so.
- **Deleting** one is no page's: a closed one shows since when it is, from which day on it may be deleted, and the words that do it at the server, and one that is being deleted what is left of it.
- **Inviting** somebody to make a workspace of their own, under Invitations ([ADR-0368](../docs/adr/workspaces.md)): name the set of limits it is made in, the days the link is open, and the one login it is for where it is for one; a note, which every operator reads and nobody else, tells one link from the next.
  The link is shown once and kept as its hash; one that was lost is taken back, and another made.
  Whoever opens it signs in, gives a name and a label, and is the first administrator of the workspace made while they watch, at the host `WORKSPACE_HOST_PATTERN` makes of the label: without that setting nobody is invited.
  A link makes one workspace.
  Every link that still opens is on the page, whoever made it and however many were made since; the ones that do not come after them, a page at a time, and say which workspace they made and not who did.
  One that stopped half-way is gone on with by whoever began it, from the same link, or by an operator in their place, who names its administrator then.
  Labels somebody would take for the deployment itself (`www`, `api`, `admin` and the like) are refused as taken ones are, and so are those programs ask by themselves for how they are set up (`wpad`, `autodiscover`, `mta-sts` and the like) and one that begins with `xn--`; an operator may still use them.
  Where the database server has fewer connections free than `WORKSPACE_CONNECTION_LIMIT`, the making is refused before anything is begun, and the link stays good: give the server room, and tell them.
  The page says beside the invitation that this happened and when, and the log how many were free and how many are needed.
- **The record** of all of it, from the pages and from these words alike, is read there, and only ever added to.

## The front door's pages

`PUBLIC_URL` itself says what the address is, and leads whoever is in a workspace to `/workspaces`: they sign in, and find each workspace their account signs in to, with its address.
A workspace is listed once somebody has signed in to it, and is off their list within minutes of their removal from it, or at the next pass of the `worker` where nobody uses the workspace; the menu of every workspace's pages leads there too.
It lists and opens nothing: who is let in is each workspace's to say, at its own address.
A browser that opens the address of a workspace that is not there, or is not served now, is shown a page that says so in its own language, with the status the answer has, `404` or `503`; one that is not served now opens there by itself once it is.
Serve the front door's host and every workspace's from the same image, as those pages are its files.
