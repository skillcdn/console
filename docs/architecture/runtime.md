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

Two roles need more than their row:

- `worker`: the clean-up of what time has ended (sessions, tokens, connection requests, uploads), the erasures under way ([ADR-0352](../adr/workspace.md)), which no other job waits for, the runs not heard from ended ([ADR-0041](../adr/runs-and-reviews.md)) and the tasks long closed put away ([ADR-0029](../adr/board.md)),
  and the reading of the organization at the git host where one is named ([ADR-0022](../adr/workspace.md)) and the Workspace's directory at Google where it is connected ([ADR-0242](../adr/workspace.md)),
  each told to the administrators after three hours of failing ([ADR-0243](../adr/workspace.md));
  the plugins' jobs and hooks, which carry what waits on the board to people away from it ([ADR-0071](../adr/decisions-and-notifications.md));
  and, with agent accounts, the note of a runner not heard from for five minutes and what the board tells its members, a notification for each member an event concerns and with it the wake of an agent account's runner,
  read from a cursor over the feed by the board's rules ([ADR-0157](../adr/decisions-and-notifications.md)), with a look every half a minute at what broke and is told of ([ADR-0404](../adr/what-broke.md)),
  their briefings on the schedule, and the wakes an account kept for itself, for a moment to come or to come again and again ([ADR-0145](../adr/agent-sessions.md), [ADR-0085](../adr/agent-sessions.md), [ADR-0397](../adr/runner.md)),
  the transcript's partitions made ahead of their month ([ADR-0086](../adr/transcript-and-usage.md)),
  and a month's detached and kept once every session of it ended, or, left open, was last heard from, thirty days ago,
  by `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ([ADR-0230](../adr/transcript-and-usage.md), [ADR-0231](../adr/transcript-and-usage.md)).
- `admin`: where a deployment holds several workspaces, `admin workspace` and `admin operator` look after them ([workspaces.md](workspaces.md#making-one-and-taking-one-away), [their words](../../deploy/workspaces.md#the-words-of-admin-workspace)).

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

A deployment that names a control database in place of its one database holds several workspaces, each such a unit: [workspaces.md](workspaces.md).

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
| Delivery | One multi-stage Dockerfile, non-root; CI builds and exercises the image on every change, and installs it from a bundle; the image of each release is published by the release workflow beside the package, at the package's version, and attested as built by it ([ADR-0092](../adr/deploy.md), [ADR-0249](../adr/deploy.md)); a deployment's own images and its rollout stay outside this repository. |

One concern needs more than its row:

- Delivery: Nothing is published from a commit whose checks did not pass ([ADR-0343](../adr/deploy.md)), and those move an installation of the release before up to the image ([ADR-0344](../adr/deploy.md)).
  The package is published by the release workflow through the registry's trusted publishing ([ADR-0007](../adr/repository.md));
  its major and minor are SkillCDN's, the one version of the main repository's packages it is built on, adopted one line at a time, and its patch its own ([ADR-0034](../adr/repository.md)).
