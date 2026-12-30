# Architecture: the runtime, the data, the deployment and the stack

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Runtime: one image, several roles

`apps/console` builds into a single container image.
The container command selects the role:

| Role | What it does | Scaling |
|---|---|---|
| `api` | Serves HTTP: the REST API for the UI and for agents' commands ([specs/rest.md](../specs/rest.md)) with its live feed, sign-in, the default UI's files. Holds no state another replica needs: a change any replica makes is told by every replica to the windows it serves, through the database's own notification channel ([ADR-0316](../adr/live-pages.md)). | Any number of replicas. |
| `worker` | Runs the schedules, each on a timer. | Any number; interruptible. |
| `runner` | Runs the agent accounts that run at the console, with no machine of their own ([ADR-0380](../adr/runner-service.md), [specs/runner/at-the-console.md](../specs/runner/at-the-console.md)). Serves no HTTP. A deployment without it offers no such account. | One works at a time, by a lock of the database; a second one waits for it. |
| `migrate` | Applies pending migrations, builds concurrently the indexes made beside a running console ([ADR-0285](../adr/deploy.md)), then exits. | Once, before a new version rolls out. |
| `verify` | Checks the months of the transcript against the chains their sessions keep ([ADR-0090](../adr/transcript-and-usage.md)), says what does not hold, then exits. Reads, and changes nothing. | By hand, by whoever keeps the database: after a month that was put away is back. |
| `admin` | Keeps who administers the workspace, the database's record ([ADR-0244](../adr/workspace.md)): `admin grant <login>` makes a member an administrator, or lets a login in to be made one at its first sign-in, `admin revoke <login>` takes that back and never from the last administrator, `admin list` says who administers and whose grant waits. Writes to the database alone, then exits. | By hand, by whoever operates the image: for the first administrator, and where none is left. |

One role needs more than its row:

- `worker`: the clean-up of what time has ended (sessions, tokens, connection requests, uploads), the erasures under way ([ADR-0352](../adr/workspace.md)), which no other job waits for, the runs not heard from ended ([ADR-0041](../adr/runs-and-reviews.md)) and the tasks long closed put away ([ADR-0029](../adr/board.md)),
  and the reading of the organization at the git host where one is named ([ADR-0022](../adr/workspace.md)) and the Workspace's directory at Google where it is connected ([ADR-0242](../adr/workspace.md)),
  each told to the administrators after three hours of failing ([ADR-0243](../adr/workspace.md));
  the plugins' jobs and hooks, which carry what waits on the board to people away from it ([ADR-0071](../adr/decisions-and-notifications.md));
  and, with agent accounts, the note of a runner not heard from for five minutes and what the board tells its members, a notification for each member an event concerns and with it the wake of an agent account's runner, read from a cursor over the feed by the board's rules ([ADR-0157](../adr/decisions-and-notifications.md)),
  their briefings on the schedule, and the wakes an account kept for itself, for a moment to come or to come again and again ([ADR-0145](../adr/agent-sessions.md), [ADR-0085](../adr/agent-sessions.md), [ADR-0397](../adr/runner.md)),
  the transcript's partitions made ahead of their month ([ADR-0086](../adr/transcript-and-usage.md)),
  and a month's detached and kept once every session of it ended, or, left open, was last heard from, thirty days ago,
  by `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ([ADR-0230](../adr/transcript-and-usage.md), [ADR-0231](../adr/transcript-and-usage.md)).

The `api` and the `worker` each hold one worker thread of previews ([ADR-0287](../adr/documents-and-files.md)):
started when a picture's preview is first asked for, with an empty environment, it decodes a PNG or a JPEG with decoders written in JavaScript and draws one preview at a time, its picture weighed by its header first, within fifteen seconds before it is ended and another started, and ends after a minute with nothing to draw;
what it drew is kept in the process's memory, 32 MiB of it, and never in storage.
A process that holds several workspaces has the one thread for all of them, which draws for each in turn; what waits, what failed and what is kept, 8 MiB of it, is each workspace's own, and the pictures that wait have one bound in bytes over all of them (`PREVIEW_WAITING_BYTES`), past which a workspace still has one of its own wait.
Its heap is bounded (`PREVIEW_HEAP_MB`), and a thread that ends or fails under a picture is that picture's failure: the process goes on.
A flag (`WORKER_IN_PROCESS`) lets `api` run the worker loop in-process for a single-container install, over one database or over every workspace of a deployment.
`GET /healthz` reports liveness and `GET /readyz` readiness (database reachable, schema at the expected version, workspace found).
On `SIGTERM` the process stops accepting work, drains what is in flight and exits within the grace period.
That bound is one rule for the `api` and the `worker`, over one database or several (`withinGrace`, `apps/console/src/stop.ts`), and counts from the signal, which the entry point listens for before it loads the role.
The jobs are told as the signal comes, beside the requests that finish: a first pass learns of it between two sweeps.
The server keeps by itself which answers are under way on each connection (`src/http/connections.ts`): one is until the system took its last byte, whatever it is made of, and its connection is then ended and waited for, half a minute at the most; what is asked on it behind its last answer is not begun and goes by unread.
Only an answer of which the system takes nothing for ten minutes is given up, with its connection, at any time: nobody is there to read it, and what is left of it is held in the process.
The system takes some megabytes ahead of the client and then nothing until a third of them is gone, which is why it is ten: one that is read at three kilobytes a second or more is never given up.
When the grace is over every pool the role opened is cut off, a silent database's and a plugin's too, its sessions ended at the server as well, whatever they wait for.
The exit codes and the probes are the process contract in [`deploy/README.md`](../../deploy/README.md#process-contract).

What a role builds over its database is a unit ([ADR-0360](../adr/workspaces.md)): the pool, the store of files, the app with its feed, the listener's connection, the jobs and the plugins, with the order they close in, made by one function from that database's configuration (`buildApiUnit`, `buildWorkerUnit`).
The HTTP server, the loaded UI and the signal that ends the process are the process's own.
A unit holds nothing in a module's scope, so a process can build several, each over a database of its own, and close one while the others serve.

## Several workspaces in one deployment

A deployment is one console over one database, unless it names a control database in place of it ([ADR-0363](../adr/workspaces.md)): then it holds several workspaces, each a console of its own.
The control database keeps which workspaces there are, the host each answers at, and, sealed under the deployment's secret, what opens each one's database and its own secret; and the record of what the operator did, which is written once.
It keeps no person, no session and no token.
Each workspace has a database and a role of its own at the control database's server, under one name drawn at random; its role makes neither databases nor roles, and is refused at every other workspace's database and at the control database ([ADR-0364](../adr/workspaces.md)).
The control database's own role makes the roles and the databases and owns the databases, so that no workspace's role lets anyone into one; it opens a workspace's database once, as it is made, or as a making that goes on finds the role let in without its schema, and is refused where it is a superuser or may become one.
Every right, and who is let in at each database, is read back from the catalogue before a workspace is said made; what another workspace's database lets in stops that workspace, and no other.
A process waits for no answer for ever: the server ends a statement that runs past its bound, the process gives up a little after that, and a connection that did not answer is ended and never used again (`src/db/client.ts`), so that a server that failed over holds neither a request nor the registry.
A connection that is not made within a bound is given up and said, and one that is closed is hung up on where nobody answers the goodbye, the listeners' among them, so that neither a step of an upgrade nor a process told to stop waits on a server that is silent.
What may take longer is waited for as long as it may take: the migrations have no bound, and the system asks after half a minute without a word whether the other side is there still; a plugin's migration has its ten minutes, and a statement of its transaction what the transaction has left.
A process holds the registry in memory (`src/tenancy/registry.ts`): it finds a workspace by the host a request names, answers for a host it does not know without a question to the control database, hears of a change on the control database's own channel, reads again on a timer, and goes on answering while the control database is away.
People sign in at the front door, the origin of `PUBLIC_URL`, which is the one address an identity provider sends anyone back to ([ADR-0362](../adr/workspaces.md)).
A workspace sends a browser there with the hash of a value it keeps in that browser; the front door (`src/tenancy/front-door.ts`) runs the provider's flow, keeps nothing of the provider's and remembers nobody, and sends the browser back to that workspace's `/auth/ticket` with a ticket that says who signed in, sealed for that workspace alone under the deployment's secret and good for a minute.
Before it does, it has the ticket's row written in that workspace's table `sign_in_tickets`, a digest of the ticket as sealed and its end, by the workspace's own unit: the row is what the ticket is good by, and only a provider's flow that succeeded has one written.
That unit is entered before the provider is asked who signed in and left once the browser is answered, so that a sign-in at the provider when the process is told to stop is finished, as any request in flight is.
Nothing a ticket says names its row, so that whoever holds the secret cannot seal another over the row of their own sign-in.
The workspace (`src/auth/ticket-login.ts`) opens the ticket, under the deployment's secret or, while a rotation lasts, the one before it, and spends it at its first reading by deleting that row, once whichever replica reads it: with no row there is no sign-in, whatever the seal says, so that neither secret signs anybody in by itself.
A row nobody read is removed once past its end, a hundred a call, where a ticket is issued or read.
The workspace signs in only the browser whose cookie answers the challenge; who is in is its own listing, and its session is nothing at another workspace.
A workspace's unit holds no provider's credential and never the deployment's secret: it is handed the reading of its own tickets,
by the `api` role, which builds the front door once for the process and answers with it at the deployment's own host (`src/tenancy/serve.ts`).
The browser remembers each sign-in it is in by a cookie of its own at the front door, five at most, so that two tabs each arrive at their workspace, and one that led nowhere ends on a page of the front door's ([ADR-0368](../adr/workspaces.md)).
Neither asks a database anything of a stranger: the front door holds no board and reads the workspaces from the process's memory, once a request at most, a workspace opens a ticket's seal before it looks for its row, and a row is written only once a provider has said who signed in.
The operator keeps the workspaces from the image: `migrate` brings the control database and then every workspace to the build's schema, one it cannot left behind and named while the others go on ([ADR-0369](../adr/workspaces.md)),
and `admin workspace new`, `list` and `check` make one, list them and read back what keeps them apart ([deploy/README.md](../../deploy/README.md#several-workspaces)).
One is kept unchanged with `admin workspace suspend`, copied out with `export` ([deploy/moving.md](../../deploy/moving.md)) and taken away with `delete` ([ADR-0370](../adr/workspaces.md), `src/tenancy/removal.ts`): shut first, then its database, its roles, its files and its row removed, each step finding what is still there, so that a run that stopped is finished by the same words.
A console of its own is taken in with `adopt` (`src/tenancy/adopt.ts`): everything that can refuse it is read first, then its database is handed over where it is by a session of whoever owns it (`src/db/control/takeover.ts`), and the control database's role opens none there, since what was left in it could be made to run with that role's rights.
A workspace is made only by the build a rollout last ran with (`src/tenancy/rollout.ts`).
`verify`, `migrate reseal` and the `admin` words of one console work on the workspace `--workspace` names, by the code a single console runs, over the configuration made of its row (`src/tenancy/unit-config.ts`): its own database, secret, name, host and place among the files.
The `worker` builds the worker's unit for each workspace in use and keeps it while it is ([ADR-0369](../adr/workspaces.md), `src/tenancy/worker.ts`): a workspace is awake for ten minutes after it was last used, which the row says and a channel of the control database tells at once,
and a quiet one gets one pass of every job every five minutes, its pool closed after it, so that the idle workspaces of a deployment hold no connection.
A quiet one's plugins have their hooks and jobs in a pass after that one and apart from it, so that a job of minutes keeps no workspace's board waiting.
A process runs the jobs of `WORKSPACES_AWAKE_AT_MOST` workspaces at once and evicts none that is in use: one that wakes past that is passed over with the quiet ones until there is room.
In a suspended workspace the pass is of two things alone, the erasures that are under way and the report of who is in it (`passErasures` in `src/roles/worker.ts`): a member who was erased is erased, however the workspace stands.
Before every start and every pass it reads over the workspace's own session what the `api` reads before it serves one (`src/tenancy/unserved.ts`), and runs no job where that does not hold.
An `api` with `WORKER_IN_PROCESS` does the same work over the registry it routes by, with units of the worker's own beside those that serve.
The `api` role serves them from one HTTP server, routed by host (`src/tenancy/front.ts`, [ADR-0361](../adr/workspaces.md)): the host is read from `Host` and from nothing else of the request, whoever sends it, and every address the process writes, a link, a cookie or the way back from the front door, is made of the workspace's row and of no header.
Whoever operates the deployment signs in at the front door too, to a session of the control database's own, and is a member of nothing by it ([ADR-0367](../adr/workspaces.md), `src/operator/`): their routes stand under `/operator/v1`, their pages are a build of their own (`web/front.html`, `@skillcdn/console/front-door`),
and what they see of a workspace is its registry's row and the numbers `src/tenancy/figures.ts` reads over one short connection, which wakes nothing.
Somebody who is signed in to nothing is answered under `/front/v1` (`src/tenancy/front-routes.ts`, [ADR-0368](../adr/workspaces.md)): the workspaces their account signs in to, and the one an invitation makes for them.
Which those are is kept in the control database, written by the `api` after a sign-in and brought by the `worker` to what each workspace says of its own members (`src/jobs/identity-report.ts`), through a function the workspace's unit is handed.
A browser that asks for a page where no workspace answers it is shown the front door's page in the refusal's place, with the refusal's status (`shown` in `src/tenancy/front.ts`).
A making begun from those pages goes on in the `api` process that was asked (`src/tenancy/makings.ts`), each step written to the workspace's row, so that any process answers how far it is.
Workspaces are made and taken away one at a time in a deployment, by a lock of the control database (`src/db/control/making.ts`), beside which the run says which one it is at: another that stopped is never shown as going on meanwhile.
However many are asked for in one process, one of them asks for that lock, on one connection, and the others wait for it in memory; what waited in vain has begun nothing and is written nowhere.
Whoever has an invitation's link may press as often as they like: it begins one making at a time, and one that ends the same way again is in the operators' record once.
The origin of `PUBLIC_URL` is the front door, where people sign in; a workspace's host is answered by its unit; any other name, and a workspace being made or taken away, is answered `404` with nothing of a workspace in it.
A suspended workspace is read: a request that asks for a change, other than signing out, is answered `403 workspace.suspended`, and so are the stream a runner reads its signals from and an agent account's reading of a secret of its own.
No read writes there either: a session or a token is not noted as used, so a session ends when it would have and is begun again by signing in.
Whoever has signed in to it before still signs in, a session being what ends, and the session is all that sign-in writes: what the workspace says of them stays as it stood, and the board is told nothing.
Nobody signs in to it for the first time, listed or not: the page is told `sign_in=suspended`, and no person, listing or event is written.
What was open in a workspace when it is suspended, such a stream among it, is let go: its state is part of what its unit was built for.
A unit is built the first time its workspace is asked something (`src/tenancy/units.ts`, [ADR-0360](../adr/workspaces.md)), once however many ask, over that same configuration of its row, with `WORKSPACE_POOL_MAX` connections, no provider and no worker's job.
Its plugins are its own ([ADR-0372](../adr/workspaces.md)): the packages of `PLUGINS_DIR` are read once for the process (`src/plugins/catalogue.ts`), a unit starts a host as a plugin of its is called, and the hosts of every unit share the places the process has for them (`src/plugins/host-room.ts`).
A plugin's role is made by the control database's role, which a unit asks through a port that names its own workspace alone (`src/tenancy/plugin-roles.ts`).
Before anything is wired on its pool the process reads, as the workspace's own role, what that session holds, whether it reaches the control database and who else is let in at its own ([ADR-0364](../adr/workspaces.md)), and whether its schema is the build's.
Another workspace's database that lets it in stops that other one: the process names the open database in an error of its log, at once and then every ten minutes, lets go of its unit, and refuses the next for it.
A workspace that fails either, or whose sealed values do not open, is answered `503 workspace.unavailable` with `retry-after` and nothing of why, that one alone, and is tried again after ten seconds; why is in the log, by the workspace's id.
A unit is closed once no request and no stream has been its for `WORKSPACE_IDLE_SECONDS`, and when the registry says that what it was built with changed, that the workspace is suspended or served again, or that it is gone.
At no moment are more than `WORKSPACES_AWAKE_AT_MOST` of them open, those being built or closed among them, beside at most four looks, a connection each, at workspaces that could not be built: past that the unit nobody uses, the longest unused first, is closed for the one asked for, and one that only streams have held for a minute after it.
While some place is held by no stream, streams are cut for nobody who has not waited a second for one: a page is not cut because two agents called at the same moment.
A workspace whose streams were cut so is back at once, and for three minutes lets those that were not go first and takes no place that was used within the last minute: agents with no page open need one for a moment at a time, and share a few among themselves between their calls.
A read that waits for a person's decision (`?wait=`) is to its unit what a stream is, from when it is let in: where its place goes to another it is answered with the decision as it stands, and whoever waits asks again.
Any other request has its unit in use until its answer has gone out whole or its connection is gone, but no longer than a minute after the last byte that connection took or brought: an answer nobody reads keeps no other workspace out, and one read slowly is not cut for another.
What was asked behind it on the same connection has a minute of its own until its turn comes, whatever goes for the one before, so that no connection keeps more than one place for longer than that.
Where every one is in use the newcomer waits five seconds for its turn and is then answered the same `503`; the log warns once a minute, with how many are open and how many wait.
Requests in flight finish first, within the grace period, and none is answered by another workspace's unit; a signal closes every unit, each its pool last, and the control database's connections after them.
`/healthz` and `/readyz` are the process's own at every name and wake no workspace: it listens at once, is ready when it has read the registry, which needs the control database at the build's schema, and stays ready while the control database is away.
A workspace someone asks something of is written down in the control database, once a minute at most, and told on the channel the `worker` hears (`workspace_awake`).

## Data and storage

PostgreSQL holds the workspace, the people, agent accounts among them, their teams, their sessions and the agents' tokens (hashed), an agent account's secrets (sealed), each with the host it belongs to, with the record of their accesses, the secrets offered to it (sealed while they wait) with what became of each,
its invitation (the hash of its code) and the accounts it holds elsewhere (their names, no secret), the categories, the projects with their members, their goals, the tasks, the runs with their reports, the comments on the tasks, the decisions with their files, the documents with their versions, the links between documents, tasks and decisions, the events, and what the plugins keep:
their installs, grants, sealed secrets, records, events and the times their jobs are due.
There is no job queue yet: the worker runs its schedules on timers.
The search over the documents is the database's own text search, on a column it keeps itself.
Identifiers are UUIDv7, except that events are numbered, since the feed is read from a point on; timestamps are `timestamptz`; events are append-only, written in the transaction of the change they record, and the commit notifies every process that listens (`pg_notify`), which is how the feed is live without any state outside the database.
One thing rewrites an event: an erasure, after which the lines that named its member name nobody ([ADR-0352](../adr/workspace.md)).
Files a run hands in, files put in a comment or on a decision, and files attached to a document, go to the blob store under their content hash, and are read back at the project's one address for files, a decision's also at the decision's own,
for whoever the decision reaches outside the project ([ADR-0068](../adr/decisions-and-notifications.md));
one implementation of that port keeps the bytes in PostgreSQL, so that the smallest install has one dependency, and the other in a bucket through the S3 API, which the console signs its own requests to,
with one pair of keys from configuration or with the credentials the platform hands the container ([ADR-0018](../adr/deploy.md)),
and which reads from the rows what was kept there before the bucket ([ADR-0016](../adr/deploy.md)).
With agent accounts it holds what is known of their runners and their signals, a record numbered per account whose writing notifies a channel of the accounts' own, so that one account's stream is woken and no reader of the board's feed is, their secrets,
sealed with the console's key as the pack tokens are ([ADR-0087](../adr/agent-secrets.md)), and, in a schema of its own, the runners' sessions and the transcript events,
append-only and partitioned by the month their session began, without foreign keys, the large payloads and the pictures in the blob store under that month ([ADR-0086](../adr/transcript-and-usage.md)), so that a past month is moved with the database's own tools.
The schema is documented in [`apps/console/README.md`](../../apps/console/README.md#data-model).

## Deployment

- **Locally:** `deploy/compose.dev.yaml` runs PostgreSQL; the console runs from the built output (`apps/console/README.md`).
  The image is built from `deploy/Dockerfile`, and CI builds and exercises it on every change.
- **On a cloud:** the same image as containers, a managed PostgreSQL and a bucket with the S3 API.
  [`deploy/README.md`](../../deploy/README.md) is the contract: the roles, the environment variables, the bucket and its keys, what a platform must provide (secrets at runtime, health probes, a stop timeout above the grace period, logs from stdout).
  The definitions of a particular deployment live outside this repository ([AGENTS.md](../../AGENTS.md), rule 8).
- **The smallest install** is [`deploy/compose.yaml`](../../deploy/compose.yaml): the image next to PostgreSQL on one machine, the worker inside the api, the files in the database and the packs in a directory, so that nothing of it needs the internet ([ADR-0031](../adr/pack.md)).
  `deploy/install.sh` makes it on a host with docker, on the published image of a release, with a database password of its own making and signing in turned on once a provider is registered:
  by a person, or by the script itself with `--github-app`, which registers a GitHub App from a manifest with one press of a person signed in to GitHub and writes what GitHub hands back into the settings ([ADR-0171](../adr/deploy.md));
  and `deploy/bundle.sh` makes the one directory a closed network carries in, the images, the files, the command for the agents' machines with what it depends on and the digest of every file,
  from which the same script installs with nothing fetched ([ADR-0092](../adr/deploy.md), [`deploy/README.md`](../../deploy/README.md#the-smallest-install-and-a-closed-network)).
- **The reference deployment is a skill,** `skills/deploying-a-console` ([ADR-0017](../adr/deploy.md)):
  the image as tasks on AWS (ECS with Fargate) next to a managed PostgreSQL (RDS) and a bucket (S3), the secrets in a parameter store, the bucket reached with the tasks' own role and no key, reached only through Cloudflare's tunnel, whose connector runs beside the `api` container;
  a private deployment repository of the organization's own builds the image from a pinned release and rolls it out on every push, `migrate` first.
  Sized by the organization, from one person to a hundred, and priced before anything is made.
  `DATABASE_CA` carries a managed database's authority where a container can mount no file.
  The first deployment on an organization's own accounts (2026-10-11) held, and what it found went back into the skill.

## Stack

Inherited from the main repository, unchanged ([ADR-0002](../adr/deploy.md)); this table records the decision, not what is installed:

| Concern | Choice |
|---|---|
| Runtime | Node.js 24 LTS, TypeScript 7, ESM only; pnpm pins itself and the runtime. |
| Monorepo | pnpm workspaces with a catalog, Turborepo, project references; packages compile to `dist/`. |
| HTTP | Hono on the Node.js adapter. |
| Command line | Node.js, the package's own code and, for the reads of a pack, `@skillcdn/cli` ([ADR-0124](../adr/pack.md)); shipped as the package's `bin`, a thin client of the REST API. |
| Validation | Zod at every boundary. |
| Skills | The main repository's packages, by version ([ADR-0031](../adr/pack.md)): `@skillcdn/core` for the address scheme, the REST contracts, the results and the renderers of what a model is given; `@skillcdn/client` for the deployment's REST API; `@skillcdn/indexer` and `@skillcdn/reader` for a pack in a directory, read on the server as a deployment reads a commit. The browser never calls a deployment. |
| Database | PostgreSQL 18; Drizzle ORM on the `pg` driver; migrations are generated, reviewed SQL files that never leave the deployable. |
| Jobs | pg-boss, adopted with the first job; until then the worker runs schedules on a timer. |
| Blob storage | The S3 API, with the console signing its own requests and no SDK ([ADR-0016](../adr/deploy.md)), on keys or on the platform's own credentials ([ADR-0018](../adr/deploy.md)); PostgreSQL rows for the smallest install. |
| Logging | pino, JSON to stdout. |
| Quality | Biome, Vitest, gitleaks. |
| Web | Vite + React, plain CSS with design tokens. The default UI is the package's composition. |
| Delivery | One multi-stage Dockerfile, non-root; CI builds and exercises the image on every change, and installs it from a bundle; the image of each release is published by the release workflow beside the package, at the package's version ([ADR-0092](../adr/deploy.md)), and attested as built by it, with every image that is built from or run named by its digest ([ADR-0249](../adr/deploy.md)); a deployment's own images and its rollout stay outside this repository. |

One concern needs more than its row:

- Delivery: The package is published by the release workflow through the registry's trusted publishing ([ADR-0007](../adr/repository.md));
  its major and minor are SkillCDN's, the one version of the main repository's packages it is built on, adopted one line at a time, and its patch its own ([ADR-0034](../adr/repository.md)).
