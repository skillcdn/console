# Decisions: several workspaces in one deployment

A deployment that holds several workspaces: what a process builds for each of them, the database that names them, and what keeps one workspace's data from another's.
The one image and its roles are in [deploy.md](deploy.md), and who is in a workspace and who administers it in [workspace.md](workspace.md).
How these pages are kept is in [README.md](README.md).

## ADR-0360: A workspace is a unit a process builds over one database, and holds nothing outside it

Everything the `api` role builds for its database but the HTTP server is one value, a unit, made by a function that is given that database's configuration: the pool, the store of files, the app with its feed, the listener's connection, the jobs and the plugins, and the order they close in.
The `worker` role's jobs over a database are a unit the same way.
A role builds one and serves it; a process that holds several workspaces builds one for each, each over a database of its own, and closes one while the others serve.
A unit keeps what it opened in itself: a module keeps state only under the pool it belongs to, and what a process makes once, the loaded UI and the thread of previews, is handed to a unit and stays its maker's to close.
Why: two workspaces in one process must share no connection, no cache and no timer, and one that is closed must leave nothing behind; a unit the roles themselves run is one whose start and shutdown every deployment tries.
Rejected: a workspace's id carried through one pool and every query, where each query is a place one workspace's rows can be read for another; a process a workspace, which keeps a process for a workspace nobody is using; a second composition for several workspaces beside the roles' own, which would drift from it.
Spec: [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles".

## ADR-0362: People sign in to a workspace at the front door, proved by a ticket read once

An identity provider knows one address to send people back to, the origin of `PUBLIC_URL`: the front door.
A workspace asks no provider who a person is: it sends the browser to the front door with the hash of a value it keeps in that browser, and the front door runs the provider's flow, drops the provider's credential and sends the browser back with a ticket.
The ticket says who signed in, for that workspace and in answer to that challenge, sealed under the deployment's secret, which no workspace holds, and good for a minute.
The workspace spends it at its first reading, before anything else is asked of it, and signs in only the browser whose cookie answers the challenge.
The front door decides nothing and remembers nobody: who is in a workspace is that workspace's listing.
Why: a provider's app has one callback, and a workspace made tomorrow must not need the provider told; a ticket spent on arrival is of no use to whoever learns its address afterwards, the one who began the sign-in among them.
Rejected: a callback address a workspace, registered one by one at the provider; a session cookie over a parent domain, which every workspace's pages would carry to the others; a ticket spent only once its browser is confirmed, which a sign-in begun by another could still use for the rest of its minute.
Spec: [runtime.md](../architecture/runtime.md), "Several workspaces in one deployment"; [deploy/README.md](../../deploy/README.md), "Several workspaces".

## ADR-0363: A deployment that holds several workspaces names a control database in place of its one database

A deployment holds several workspaces where it names a control database in place of its one database, never beside it; without one it is a single console, configured and migrated as before.
The control database is a registry and a record: which workspaces there are, the host each answers at, what opens each one's database and its own secret, sealed under the deployment's secret, and what an operator did, a row an act, which a trigger keeps from being changed or removed.
It keeps no person, no session, no token and nothing a workspace holds.
Its migrations are a set of their own, applied by `migrate` under a lock of their own.
A process reads the registry once and answers from memory, sealed values still sealed; it reads again when told of a change and on a timer, and goes on answering while the control database is away.
A request is routed by its host, read strictly, and a workspace keeps the host it was given.
Why: a single console must not pay for a mode it does not use; a request must not wait on a second database, nor fail with it.
Rejected: a list of workspaces in every board's database, which shows each the others; asking the control database at each request, which makes it every request's dependency; a path a workspace, where all share one origin and its cookies.
Spec: [runtime.md](../architecture/runtime.md), "Several workspaces in one deployment"; [deploy/README.md](../../deploy/README.md), "Several workspaces".

## ADR-0364: A workspace is a database and a role of its own, under a name drawn at random, with every right read back

Each workspace has a database at the control database's server and a role that owns it, both under one name drawn at random: a name at the server says nothing of whose it is, and nothing a person typed is ever part of one.
`PUBLIC` holds nothing on that database, nor `CONNECT` on the control database, so a workspace's role is refused at every other workspace's database and at the control database.
The databases every role of a server may open, its maintenance database and `template1`, keep nothing of the console's, and a workspace's database is copied from `template0`, which takes no connection.
The role makes neither databases nor roles: one it made would sign in under no limit of its own, one grant away from another workspace's database, so a plugin's roles in this mode are to be made for the workspace by the control database's role, each with a limit.
A server older than 16 is refused, where a role that may make roles, as the control database's must, could give itself any role of the server; the schema needs 18.
The control database's role is no superuser: it acts as the owner only to close the new database, and gives that up.
No grant or revoke is taken for done, since PostgreSQL only warns of one it could not make: each is read back from the catalogue, and a workspace stays `making`, served to nobody, until all of it holds; the same words again finish it.
An operator's check reads the same back of every workspace, and a process that serves them is to refuse one whose separation does not hold.
Why: what keeps one workspace's rows from another's is the database's own refusal, which no query of the console can forget.
Rejected: a schema a workspace with row security, where one missed policy shows another's rows; one role for every database, which any process could cross; names made of the workspace's own, which put what a person typed into statements.
Spec: [runtime.md](../architecture/runtime.md), "Several workspaces in one deployment"; [deploy/README.md](../../deploy/README.md), "Several workspaces".

## ADR-0369: The image's roles work over every workspace of a deployment: one rollout, and jobs for the workspaces in use

`migrate` brings the control database to its build's schema, writes that build's newest migration of the board as the deployment's target, and migrates every workspace that is made, a few at a time, each under its own lock.
One that fails is left behind and named while the others go on, and the run ends with `1`; the next run goes on with it.
Only the build whose schema is the target makes a workspace: the making reads the target as it begins and again, under a lock the rollout's write waits for, as it says the workspace made.
The `worker` keeps a workspace's jobs running while it is in use; each quiet one gets a pass of every job every few minutes, and holds no connection between two.
`verify`, `migrate reseal` and a single console's `admin` words name one workspace, and run a single console's code over its database under its own secret, which a word of its own rotates.
Why: one command and one exit code are what a rollout waits for already; a workspace made by another build meanwhile would be at a schema no rollout looks at again; a workspace nobody uses must cost no connection.
Rejected: stopping at the first workspace that fails, where one broken database keeps every other from a release; migrating a workspace when it is first served, where a person meets the failure at a request; timers for every workspace always, which spend the server's connections on the idle.
Spec: [deploy/README.md](../../deploy/README.md), "Several workspaces".
