# Architecture: several workspaces in one deployment

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It says how the code holds several workspaces apart and serves them from one process; how one is set up and looked after is [deploy/workspaces.md](../../deploy/workspaces.md), and why it is so [the decisions](../adr/workspaces.md).

A deployment is one console over one database, unless it names a control database in place of it ([ADR-0363](../adr/workspaces.md)): then it holds several workspaces, each a console of its own.
Everything below is of the second; the first runs the same units, one of each.

## The databases

- **The control database** keeps which workspaces there are, the host each answers at and, sealed under the deployment's secret, what opens each one's database and its own secret; the record of what the operator did, which is written once;
  and of people the operators, which account signs in to which workspace, and of an invitation whom it is for while it opens and who used it until they sign in.
  It keeps nothing of a board and nobody's token.
- **Each workspace has a database and a role of its own** at the control database's server, under one name drawn at random ([ADR-0364](../adr/workspaces.md)).
  Its role makes neither databases nor roles, and is refused at every other workspace's database and at the control database.
  The control database's role makes the roles and owns the databases, so that no workspace's role lets anyone into one, and is refused where it is a superuser or may become one.
- **Every right is read back**, and who is let in at each database, before a workspace is said made and before a process serves one: what another workspace's database lets in stops that workspace, and no other.
- **Nothing waits for ever** (`src/db/client.ts`).
  The server ends a statement past its bound, the process gives up a little later, and a connection that did not answer is ended and never used again, so that a server that failed over holds neither a request nor the registry.
  The migrations have no bound, and the system asks after half a minute without a word whether the other side is still there.

## The way in

People sign in at the front door, the origin of `PUBLIC_URL`, the one address an identity provider sends anyone back to ([ADR-0362](../adr/workspaces.md)).

1. A workspace sends a browser there with the hash of a value it keeps in that browser.
2. The front door (`src/tenancy/front-door.ts`) runs the provider's flow, and sends the browser back to that workspace's `/auth/ticket` with a ticket that says who signed in, sealed for that workspace alone under the deployment's secret and good for a minute.
   Before it does, the workspace's own unit writes the ticket's row, a digest of the ticket as sealed and its end: only a provider's flow that succeeded has one written.
3. The workspace (`src/auth/ticket-login.ts`) opens the ticket and spends it at its first reading by deleting that row, whichever replica reads it.
   With no row there is no sign-in, whatever the seal says, so that the secret by itself signs nobody in.
   It signs in only the browser whose cookie answers the challenge; who is in is its own listing, and its session is nothing at another workspace.

A workspace's unit holds no provider's credential and never the deployment's secret: it is handed the reading of its own tickets.
Neither side asks a database anything of a stranger: the front door reads the workspaces from the process's memory, a workspace opens a ticket's seal before it looks for its row, and a row is written only once a provider has said who signed in.

The front door has pages of its own beside that ([ADR-0367](../adr/workspaces.md), [ADR-0368](../adr/workspaces.md)), a build of their own (`web/front.html`, `@skillcdn/console/front-door`):

- **The operator's**, under `/operator/v1` (`src/operator/`): whoever operates the deployment signs in to a session of the control database's own and is a member of nothing by it.
  What they see of a workspace is its registry's row and the numbers `src/tenancy/figures.ts` reads over one short connection, which wakes nothing.
  A workspace asks one thing of them, whether the account a member signs in with is an operator's (`src/tenancy/operating.ts`), for what its administrators do only where they are one too ([ADR-0406](../adr/workspace.md)); no answer is no.
- **Everybody's**, under `/front/v1` (`src/tenancy/front-routes.ts`): the workspaces their account signs in to, and the one an invitation makes for them.
  Which those are is written by the `api` after a sign-in and brought by the `worker` to what each workspace says of its own members (`src/jobs/identity-report.ts`).
- **In a refusal's place**: a browser that asks for a page where no workspace answers it is shown the front door's page with the refusal's status (`shown` in `src/tenancy/front.ts`), and a program is told where the front door lists one's workspaces.

## Serving them

The `api` serves every workspace from one HTTP server, routed by host ([ADR-0361](../adr/workspaces.md), `src/tenancy/front.ts`).
The host is read from `Host` and from nothing else of the request, and every address the process writes, a link, a cookie or the way back from the front door, is made of the workspace's row and of no header.

- **The registry** (`src/tenancy/registry.ts`) is held in memory: it finds a workspace by its host, answers for a host it does not know without a question to the control database, hears of a change on the control database's own channel, reads again on a timer, and goes on answering while the control database is away.
- **A unit** ([ADR-0360](../adr/workspaces.md), `src/tenancy/units.ts`) is built the first time its workspace is asked something, once however many ask, over a configuration made of its row (`src/tenancy/unit-config.ts`), with `WORKSPACE_POOL_MAX` connections, no provider and no worker's job.
  First the process reads, as the workspace's own role, what that session holds, whether it reaches the control database, who else is let in at its database, and whether its schema is the build's.
  A workspace that fails that, or whose sealed values do not open, is answered `503 workspace.unavailable` with nothing of why, that one alone, and is tried again after ten seconds; why is in the log, by the workspace's id.
- **A unit is closed** once no request and no stream has been its for `WORKSPACE_IDLE_SECONDS`, and when the registry says that what it was built with changed, that the workspace is suspended, closed or served again, or that it is gone.
  Requests in flight finish first, and none is answered by another workspace's unit.
- **At most `WORKSPACES_AWAKE_AT_MOST` are open at once**, those being built or closed among them, beside at most four looks at workspaces that could not be built.
  Past that the unit nobody uses, the longest unused first, is closed for the one asked for, and one that only streams have held for a minute after it; a read that waits for a decision (`?wait=`) is to its unit what a stream is.
  A workspace whose streams were cut lets those that were not go first for three minutes, so that a few that only listen share the places among themselves.
  An answer nobody reads keeps no other workspace out: it holds its place until a minute after the last byte its connection took.
  Where every unit is in use the newcomer waits five seconds and is then answered the same `503`.
- **The plugins of a unit are its own** ([ADR-0372](../adr/workspaces.md)): the packages of `PLUGINS_DIR` are read once for the process (`src/plugins/catalogue.ts`), a unit starts a host as a plugin of its is called, and the hosts of every unit share the places the process has for them (`src/plugins/host-room.ts`).
  A plugin's role is made by the control database's role, which a unit asks through a port that names its own workspace alone (`src/tenancy/plugin-roles.ts`).
- **What a workspace may take of the process**, in points, in flight and in time, is counted where its set of bounds says so ([ADR-0366](../adr/workspaces.md)).
- **A suspended workspace is read** ([ADR-0370](../adr/workspaces.md)): a request that asks for a change, other than signing out, is answered `403 workspace.suspended`, and so are the stream a runner reads its signals from and an agent account's reading of a secret of its own.
  No read writes there either, and whoever has signed in before still does, the session being all that sign-in writes.
  A closed one is not read either: whatever is asked at its host is answered `403 workspace.closed` before a unit is built, and nothing in its database is touched but by an erasure that was begun, and by its opening.

`/healthz` and `/readyz` are the process's own at every name and wake no workspace: it is ready when it has read the registry, which needs the control database at the build's schema, and stays ready while the control database is away.

## The jobs

The `worker` builds the worker's unit for each workspace in use and keeps it while it is ([ADR-0369](../adr/workspaces.md), `src/tenancy/worker.ts`).
A workspace is awake for ten minutes after it was last used, which its row says and a channel of the control database (`workspace_awake`) tells at once.
A quiet one gets one pass of every job every five minutes, its pool closed after it, so that the idle workspaces of a deployment hold no connection; its plugins' hooks and jobs have a pass after that one and apart from it.
A process runs the jobs of `WORKSPACES_AWAKE_AT_MOST` workspaces at once and evicts none that is in use: one that wakes past that is passed over with the quiet ones until there is room.
In a suspended workspace the pass is of two things alone, the erasures that are under way and the report of who is in it; a closed one gets that pass until no such erasure is left, and none after.
No erasure is begun in either: the time of a workspace that is not served stands still, and is taken out of its dates as it is served again ([ADR-0407](../adr/workspace.md), `src/tenancy/opening.ts`).
Before every start and every pass it reads over the workspace's own session what the `api` reads before it serves one (`src/tenancy/unserved.ts`), and runs no job where that does not hold.
An `api` with `WORKER_IN_PROCESS` does the same work over the registry it routes by, with units of the worker's own beside those that serve.

## Making one, and taking one away

- **A rollout** (`src/tenancy/rollout.ts`): `migrate` brings the control database and then every workspace to the build's schema, one it cannot left behind and named while the others go on, and a workspace is made only by the build a rollout last ran with.
- **One is made or taken away at a time**, by a lock of the control database (`src/db/control/making.ts`), however many processes are asked.
  A making begun from a page goes on in the `api` that was asked (`src/tenancy/makings.ts`), each step written to the workspace's row, so that any process answers how far it is.
- **Every such word is said again until it is done** ([ADR-0370](../adr/workspaces.md)): each step finds what is still there, so that a run that stopped is finished by the same words.
  `delete` (`src/tenancy/removal.ts`) is of a closed workspace, thirty days after or at once with `--now`, and of no route: it shuts the database first, then removes it, its roles, its files and its row.
  `adopt` (`src/tenancy/adopt.ts`) reads everything that can refuse it first; then the console's database is handed over by a session of whoever owns it (`src/db/control/takeover.ts`), and the control database's role opens none there, since what was left in it could be made to run with that role's rights.
- **The words of one console** (`verify`, `migrate reseal`, `admin grant`) work on the workspace `--workspace` names, by the code a single console runs.

That one workspace reaches nothing of another is held by tests that take the routes from the routers, the tables from the schema and the sources from the imports ([ADR-0371](../adr/workspaces.md)).
