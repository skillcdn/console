# Decisions: several workspaces in one deployment

A deployment that holds several workspaces: what a process builds for each of them, the origin each is served at, the database that names them, and what keeps one workspace's data from another's.
The one image and its roles are in [deploy.md](deploy.md), and who is in a workspace and who administers it in [workspace.md](workspace.md).
How these pages are kept is in [README.md](README.md).

## ADR-0360: A workspace is a unit a process builds over one database, and holds nothing outside it

Everything the `api` role builds for its database but the HTTP server is one value, a unit, made by a function given that database's configuration: the pool, the store of files, the app with its feed, the listener's connection, the jobs and the plugins, and the order they close in.
The `worker` role's jobs over a database are a unit the same way.
A role builds one and serves it; a process that holds several workspaces keeps them in one module, which nothing else reaches: one for each, built when its workspace is first asked something and closed when it is not used, while the others serve.
It keeps a bounded number: past that the one unused the longest gives way, then one that is only listened to for a minute, whose workspace goes behind the others for three minutes.
Meanwhile its pages keep what they show and what is done there is refused, half the time with twice as many pages as places, no longest promised: then the number is raised.
A unit keeps what it opened in itself: a module keeps state only under the pool it belongs to, and what a process makes once, the loaded UI and the thread that draws previews, is handed to a unit and stays its maker's to close; the thread takes the units in turn, one picture each, and what it drew, what failed and what waits is each unit's, within one bound in bytes for all that waits.
Why: two workspaces in one process must share no connection, no cache and no timer, and one that is closed must leave nothing behind; a page that is cut comes back and stays, where agents need a place for a moment at a time.
Rejected: a unit used lately kept as a stream's is, which shuts agents out where they are many; a workspace's id carried through one pool and every query, where each query may read one workspace's rows for another; a process a workspace, which keeps one for a workspace nobody uses.
Spec: [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles"; [workspaces.md](../architecture/workspaces.md), "Serving them".

## ADR-0361: A workspace is an origin of its own, and a request is its host's

A process that serves several workspaces has one HTTP server, and the host a request names says whose it is: no path, no cookie and no claim of a token does.
Each workspace is served at a host of its own, so that a browser keeps one workspace's cookies, storage and links from another's by its own rule; the deployment's own origin is the front door, and any other name is answered as nothing, with no word of a workspace in it.
The host is read from `Host` and from nothing else, a trusted proxy's `X-Forwarded-Host` neither; what is not plainly one name is nobody's.
A suspended workspace is read and takes no change, no read writing anything there either, and its streams are let go: no runner is handed what wakes its agent, and no agent a secret of its own, which it works with elsewhere; a closed one is not read; one being made or taken away is answered as no workspace; one that cannot be served is unavailable alone, with when to ask again and nothing of why.
The probes are the process's own: answered at every name, waking no workspace.
A unit asks no provider who anyone is: people arrive signed in.
Why: an origin is the one line a browser holds itself, and a host is read before anything a client may forge.
Rejected: a path a workspace, where all share one origin's cookies and storage; a header or a token that names the workspace, which whoever sends it writes; a workspace's own readiness as the process's, where one workspace's database takes every other out of service.
Spec: [workspaces.md](../architecture/workspaces.md), "Serving them"; [deploy/workspaces.md](../../deploy/workspaces.md), "`api`".

## ADR-0362: People sign in to a workspace at the front door, proved by a ticket read once

An identity provider knows one address to send people back to, the origin of `PUBLIC_URL`: the front door.
A workspace asks no provider who a person is: it sends the browser to the front door with the hash of a value it keeps in that browser, and the front door runs the provider's flow, drops the provider's credential and sends the browser back with a ticket.
The ticket says who signed in, for that workspace and in answer to that challenge, sealed under the deployment's secret, which no workspace holds, and good for a minute.
It is good only if the front door issued it, which leaves a row in that workspace's database that no secret writes, named by a digest of the ticket as sealed.
The workspace opens it, spends it at its first reading by deleting that row, before all else, and signs in only the browser whose cookie answers the challenge.
The front door decides nothing and remembers nobody: who is in a workspace is that workspace's listing.
A suspended workspace lets in whoever it has written down, and nobody new.
Why: a provider's app has one callback, and a workspace made tomorrow must not need the provider told; a ticket spent on arrival is of no use to whoever learns its address afterwards, the one who began the sign-in among them;
a seal proves what a ticket says, never that one was issued: the secret alone would sign anyone in.
So both secrets of a rotation open a ticket ([ADR-0127](deploy.md)): neither makes one good, and refusing the older would only turn away sign-ins between two processes.
Rejected: a callback address a workspace, registered one by one at the provider; a session cookie over a parent domain, which every workspace's pages would carry to the others; a ticket spent only once its browser is confirmed, which a sign-in begun by another could still use for the rest of its minute;
a row named by an id in the ticket, which whoever holds the secret copies from one issued to themselves.
Spec: [workspaces.md](../architecture/workspaces.md), "The way in"; [deploy/workspaces.md](../../deploy/workspaces.md), "Signing in".

## ADR-0363: A deployment that holds several workspaces names a control database in place of its one database

A deployment holds several workspaces where it names a control database in place of its one database, never beside it; without one it is a single console, configured and migrated as before.
It is a registry and a record: which workspaces there are, the host each answers at, what opens each one's database and its own secret, sealed under the deployment's secret, and what an operator did, a row an act, which a trigger keeps from being changed or removed.
It keeps no person, no session, no token and nothing a workspace holds.
Its migrations are a set of their own, applied by `migrate` under a lock of their own.
A process reads the registry once and answers from memory, sealed values still sealed, and an unknown host costs it no question; it reads again when told of a change and on a timer, and goes on answering while the control database is away.
A request is routed by its host, read strictly, and a workspace keeps the host it was given, never the deployment's own.
Why: a single console must not pay for a mode it does not use; a request must not wait on a second database, nor fail with it.
Rejected: a list of workspaces in every board's database, which shows each the others; asking the control database at each request, or of each unknown host, which makes it every request's dependency.
Spec: [workspaces.md](../architecture/workspaces.md), "The databases"; [deploy/workspaces.md](../../deploy/workspaces.md), "The control database".

## ADR-0364: A workspace is a database and a role of its own, under a name drawn at random, with every right read back

Each workspace has a database, copied from `template0`, and a role at the control database's server, both under one name drawn at random: nothing a person typed is in a name there.
The control database's role owns the databases, and opens each once, as it is made, when it has read back that `PUBLIC` holds nothing on it; a workspace's role holds what it works with in its own, with no right to pass on.
A workspace's role makes neither databases nor roles, so the control database's role makes a plugin's too (ADR-0372).
That role makes roles and databases and needs no more: a superuser, or one that may become one, is refused, and a server older than 16, where it could give itself any other.
Every right, and who is let in, is read back from the catalogue, since PostgreSQL only warns of a grant it could not make; a workspace stays `making`, served to nobody, until all holds.
One server does not keep apart who waits at a database's door, which any role may hold up by naming it: whoever does is found by the lock, never by their role's name, and said with what ends it, with no standing right over sessions (`pg_signal_backend`).
What that role lends itself for a mend it gives back in the same transaction, and what stayed lent, to it or to a workspace's role over its plugin's, is named as any other breach is, another deployment's by its own check.
What is amiss at a workspace's own database, or its role let in at the control database, keeps that workspace from being made and from being served, and no other: one whose database is open is named in the log by whichever process finds it.
Why: what keeps one workspace's rows from another's is the database's own refusal, which no query can forget.
Rejected: the workspace's role as its database's owner, which lets in whom it likes and so stopped every other's making; a schema a workspace with row security, where one missed policy shows another's rows; one role for every database.
Spec: [workspaces.md](../architecture/workspaces.md), "The databases"; [deploy/workspaces.md](../../deploy/workspaces.md), "What keeps them apart".

## ADR-0365: What a workspace may hold is a named set of numbers the deployment writes

`WORKSPACE_LIMIT_SETS` names sets of bounds: the people, the agent accounts, the bytes of the files and the plugins turned on that a workspace holds as a whole, beside the package's own bounds, which a set narrows and never widens.
The code knows one name, `default`, for a workspace that names no set and for a console over its one database; any other is the operator's and means its numbers alone.
A workspace is held to the package's bounds, then its set's, then what its own row says beyond them, until a moment or without end; a row naming a set that is gone is served by `default`, one with a bound this image does not read is held to the others, and the operator's check says both.
At a bound only the request that would add one more is refused; at four fifths its administrators are told, once a crossing.
Every file it keeps is counted, in one place, with what is on its way: a process passes the bound by nothing, several by what the others write at that moment.
Why: numbers under a name the code never reads keep what a set is sold as out of the code; refusing only the one more keeps a narrowed bound from being an outage.
Rejected: a table of plans the code names; a counter beside the rows, which drifts; refusing a workspace whose set is gone, an outage by one typing mistake; taking someone out to fit a narrowed bound; a bound for one member.
Spec: [deploy/README.md](../../deploy/README.md), "What a workspace may hold"; [workspace.md](../specs/rest/workspace.md).

## ADR-0366: What a workspace may take of a process is counted in points, in flight and in time, where its set says so

Where a set names `protect`, each `api` process counts a workspace's requests and each member's (all their sessions and tokens): points a minute with a burst, requests in flight, each until its answer is gone, and milliseconds of answering; without it nothing is counted.
A read costs 1, a write 5, a heavy route 20; a test fails where one with a form or a long body is not placed in `points.ts`.
Whoever presents nothing the console knows, and everybody before sign-in, is counted by address and never against the workspace; nor is a request no route finds a member in.
No outsider and no single member takes the answering from the others (several may): a member has less than the workspace, their debt leaves the others a part, and whose a secret is stays known for a day.
One too many is refused before its route runs, `429 request.limited` with the seconds to wait.
On every console a body and a stream have their bounds, and an answer nobody takes anything of for ten minutes ends.
Why: a database of its own keeps nobody out of a process's time; a count in memory costs no query.
Rejected: a share for each token, of which three were the whole; one meter for all addresses past a number, emptied by whoever holds many; a counter the processes share, one more service; a bound on requests alone, by which an upload is a read; a request in flight until its answer begins, by which files nobody read filled the process.
Spec: [deploy/README.md](../../deploy/README.md), "How much of a process a workspace may take"; [rest.md](../specs/rest.md), "Conventions".

## ADR-0367: An operator signs in at the front door, is a member of no workspace, and is shown numbers

An operator of a deployment of several workspaces works at `/operator` of its own origin, by a grant that `admin operator grant` gives a login and no page gives.
Their session is the control database's: twelve hours, ended at once with the grant, in a cookie no workspace's host is sent; no token opens the operator's routes, and a write asks for the front door's own origin.
A grant is bound to the account that first signs in with its login, so that a login given up and taken by another operates nothing.
A workspace is made, renamed, moved to another host, held to other limits, given an administrator, suspended and closed there, the last by its short name typed again; each is a line of the record with who, what it was before and after.
Its administrators name it too (ADR-0035): a line that says so, and not who.
Each names the workspace the page showed by its id, and what is changed of it, compared again under the lock: a short name is another's the moment its workspace is gone, and what a colleague changed since is refused.
A page shows the registry's row and numbers: its code is handed `WorkspaceFigures` and imports no query of a board.
Looking wakes nothing, and is not a use of it.
Why: an operator can read a database with their own hands, and that is theirs to answer for; a page that could show a title would be a door into every workspace behind one browser.
Rejected: an operator as an administrator of every workspace, a member nobody in it invited; entering a workspace in somebody's place; granting operators from a page, where one stolen session makes another.
Spec: [deploy/workspaces.md](../../deploy/workspaces.md), "The operator's pages"; [security.md](../architecture/security.md).

## ADR-0368: The front door has pages of its own, lists somebody's workspaces, and makes one by an invitation

A sign-in that ends at the front door ends on one of its pages, with what to do next.
A browser holds a cookie for each sign-in it is in, five at most: two tabs that sign in to two workspaces each arrive at their own.
A browser at a host no workspace answers is shown those pages too, with the refusal's own status and the way to that list.
Somebody there who asks for their workspaces, or follows an invitation, signs in to nothing: the provider says which account theirs is, and their browser keeps that, sealed, for half an hour.
The list is `workspace_identities`, a provider's own id for an account beside a workspace, brought every few minutes to what the workspace says of its members; it opens nothing.
An invitation is a code kept as its hash, on a set of limits an operator names, spent in the transaction that writes the row of the workspace it makes; whoever spent it alone goes on with a making that stopped.
An operator's note on it, for every operator to read and nobody else, goes with it and stands in no record.
Of people it keeps whom it is for while it opens, and who used it until they are in that workspace's list or it is gone: an erasure needs no step here, and no page says who used one.
Every code that opens nothing for somebody is answered the same.
Why: people in several workspaces had no place to find them from; and a team starts without the operator at a terminal, while who may start one stays the operator's word.
Rejected: one cookie that holds every attempt, which two answers at once write over each other; a session at the front door, one more thing to take; asking every workspace who is in it, which wakes them all; making a workspace for whoever comes.
Known limits: whoever holds `AUTH_SECRET` seals such a word of who they are, as they seal everything; the codes tried are counted by each process.
Spec: [workspaces.md](../architecture/workspaces.md), "The way in"; [deploy/workspaces.md](../../deploy/workspaces.md), "The front door's pages".

## ADR-0369: The image's roles work over every workspace of a deployment: one rollout, and jobs for the workspaces in use

`migrate` brings the control database to its build's schema, writes its newest migration as the deployment's target, never over a later build's, and migrates every made workspace, a few at a time, each under its own lock.
One that fails is left behind and named while the others go on, and the run ends with `1`; the next takes it up.
Only the build whose schema is the target makes a workspace: the making reads it as it begins, and again as it ends, under a lock the rollout's write waits for.
The `worker`, or an `api` told to, runs a workspace's jobs while it is in use, so many at once, and passes over the others every few minutes with no connection between; never where the `api` would not serve it.
In a suspended one the erasures alone go on (ADR-0352), and the word of who is in it.
`verify`, `migrate reseal` and a console's `admin` words name one workspace, and run over its database under its own secret.
A word turns that secret, and forgets the one before only once the turn is minutes old and a sealing finds nothing it opens.
Why: a rollout waits for one command and one exit code already; a workspace made by another build would be at a schema no rollout looks at again; a workspace nobody uses must cost no connection.
Rejected: stopping at the first failure, where one broken database keeps the others from a release; migrating a workspace when it is first served, where a person meets the failure; timers for every workspace, which spend connections on the idle.
Spec: [workspaces.md](../architecture/workspaces.md), "The jobs"; [deploy/workspaces.md](../../deploy/workspaces.md), "The roles over every workspace".

## ADR-0370: A workspace is taken in, left with everything, closed and taken away whole, by words said again until they are done

`suspend` keeps a workspace read and not changed; `close` keeps everything, lets nobody in and says so; `resume` serves it again, from either.
`export` says how one is copied out, with its secret, which no copy carries, and each of its files by name: never by a prefix, which may be the deployment's own, over everybody's.
`adopt` takes a console in where its database is: what can refuse it is read first, then everything there is the workspace's role's alone, sealed again under a secret of its own.
A plugin's row policies go along.
No session opens a console's database with more than its own plain role holds: what was left there may run for whoever opens it.
`delete` is of a closed one, thirty days after or at once by a word more, on no page and never by itself.
It removes the database, the roles, the files, which one half taken in leaves to its console, and last the row, which names it while anything but a shut role is left.
Each step goes on from what the server and the bucket show, so the same words finish a run that stopped, and what could not be removed is said.
One line of the operator's record outlives it.
Why: people build on a deployment somebody else runs, and are owed that they can leave with everything, that no slip takes their work, and that what is deleted is gone.
Rejected: a superuser's session after a look for what is hostile, which finds no end of ways, or with `set role`, which what runs there sets back; an archive the console writes; copying a console in, a moment behind it; a deletion by itself; ending a closed one's sessions; removing the row first, which forgets where the rest is.
Spec: [deploy/workspaces.md](../../deploy/workspaces.md), "The words of `admin workspace`"; [deploy/moving.md](../../deploy/moving.md).

## ADR-0371: The wall between workspaces is held by tests that take what there is from the code, never from a list

What must not cross from one workspace to another is asked of everything there is, taken from the code: every route from the routers as the process makes them, every table from the schema and the database, every source by reading it.
Each route of one workspace is asked with every kind of sign-in there is at another seeded alike, and by its own people with each thing of the other's it can name, once the other has asked for it: the answer is what a made-up sign-in and a made-up id get, and a digest of the other's whole database is the same after.
A visitor of the front door is told nothing, on any of its routes, of a workspace they are not in.
What else comes in, a header, an undeclared query, a credential, is on a list held equal to the sources.
A query that leaves its condition out reads and changes its own workspace's rows alone, and its role is refused at the other's database by the server.
A module keeps nothing at its top but what a list names with its reason, and no file a unit is built from names what holds every workspace.
What is new and asked by nothing fails, with words that say what to add, and so does an answer in whose place the other's would not be known.
One thing is left to whoever adds it: a field of a body that names a thing by a new word, which looks like every other word.
Why: the wall is the database's refusal, and what goes round it is a cache or a route written by somebody who never thought of a second workspace.
Rejected: a list of what to ask, which the next route is left out of; a review as the only reader, which has to remember every time.
Spec: [apps/console/AGENTS.md](../../apps/console/AGENTS.md), "Rules"; [apps/console/README.md](../../apps/console/README.md), "Tests".

## ADR-0372: The operator chooses the plugins, a workspace turns them on for itself, and a process bounds the hosts of all

`PLUGINS_DIR` is the deployment's, and nobody in a workspace brings code; what is on, consented to and configured is each workspace's, with its own records, schema and roles.
A plugin's host works for one workspace and never for two, started by the first call into it.
A process has `WORKSPACES_PLUGIN_HOSTS_AT_MOST` up at once: the idle one unused the longest is ended for the next, one at work never, and no workspace has more than half the places.
A hook or a job that finds no place waits for its next pass, with no try counted.
What a host takes of the process that serves everybody is counted, what was read for it by what came: past a fifth of its thread the host waits a moment, an answer without an end is cut off as it comes, and a thread that works on after its calls is ended.
The control database's role makes a plugin's role, named after its workspace's database and let in there alone; a unit asks for its own through a port that names no other.
A quiet workspace's plugins have a pass of their own, and `migrate` upgrades each workspace's plugins after its schema, a failure that workspace's.
Why: code is trusted once, by whoever answers for the machine, and memory grows with what is used at once, not with who signed up.
Rejected: one host for several workspaces, whose memory holds two organizations' data; a host kept up for each; `CREATEROLE` for a workspace's role, which reaches past its database.
Spec: [host-and-lifecycle.md](../specs/plugins/host-and-lifecycle.md), "Several workspaces"; [records-and-sql.md](../specs/plugins/records-and-sql.md).
