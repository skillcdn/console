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
`PUBLIC` holds nothing on that database, nor `CONNECT` on the control database, so a workspace's role is refused at every database but its own, and so is a role it makes itself.
The role may make roles, which PostgreSQL holds to those it made from 16 on: an older server is refused, and the schema needs 18.
The control database's role is no superuser: it acts as the owner only to close the new database, and gives that up.
No grant or revoke is taken for done, since PostgreSQL only warns of one it could not make: each is read back from the catalogue, and a workspace stays `making`, served to nobody, until all of it holds; the same words again finish it.
An operator's check reads the same back of every workspace, and a process that serves them is to refuse one whose separation does not hold.
Why: what keeps one workspace's rows from another's is the database's own refusal, which no query of the console can forget.
Rejected: a schema a workspace with row security, where one missed policy shows another's rows; one role for every database, which any process could cross; names made of the workspace's own, which put what a person typed into statements.
Spec: [runtime.md](../architecture/runtime.md), "Several workspaces in one deployment"; [deploy/README.md](../../deploy/README.md), "Several workspaces".

## ADR-0369: The image's roles work over every workspace of a deployment: one rollout, and no workspace made beside it

`migrate` over a deployment that holds several workspaces brings the control database to its build's schema, writes that build's newest migration of the board as the deployment's target, and then migrates every workspace that is made and not being taken away, a few at a time, each under its own database's lock.
A workspace that fails is left behind and named, the others are not kept waiting for it, and the run ends with `1`; a run after it goes on, and finds nothing to do where nothing is left.
A workspace is made only by the build whose schema is the target: the making reads it before it begins, and again as it says the workspace made, under a lock the rollout's write waits for.
One still being made is left to the word that makes it, and counts as nothing left behind: it is served to nobody.
Why: one command and one exit code are what a deployment's rollout waits for already; a workspace made by another build while a rollout runs would be at a schema no rollout looks at again.
Rejected: stopping at the first workspace that fails, where one broken database keeps every other from a release; migrating a workspace when it is first served, where the failure is met by a person at a request and the rollout says nothing of it; a migration run by each process at its start, which the replicas would race.
Spec: [deploy/README.md](../../deploy/README.md), "Several workspaces".
