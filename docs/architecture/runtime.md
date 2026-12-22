# Architecture: the runtime, the data, the deployment and the stack

> A page of the [architecture](../architecture.md), whose index has the overview and names the other areas.
> It describes the console as it is built, unless it says otherwise, and is kept current in the change that makes it otherwise.

## Runtime: one image, several roles

`apps/console` builds into a single container image.
The container command selects the role:

| Role | What it does | Scaling |
|---|---|---|
| `api` | Serves HTTP: the REST API for the UI and for agents' commands ([specs/rest.md](../specs/rest.md)) with its live feed, sign-in, the default UI's files. Holds no state another replica needs: a change any replica makes reaches every replica's feed subscribers through the database's own notification channel. | Any number of replicas. |
| `worker` | Runs the schedules, each on a timer. | Any number; interruptible. |
| `migrate` | Applies pending migrations, builds concurrently the indexes made beside a running console ([ADR-0285](../adr/0285-an-index-on-a-table-the-board-writes-is-built-concurrently-by-migrate-after-the-migrations-and-a-tasks-events-are-read-newest-first-by-one.md)), then exits. | Once, before a new version rolls out. |
| `verify` | Checks the months of the transcript against the chains their sessions keep ([ADR-0090](../adr/0090-a-sessions-events-are-held-by-a-chain-whose-head-stays-with-the-session.md)), says what does not hold, then exits. Reads, and changes nothing. | By hand, by whoever keeps the database: after a month that was put away is back. |
| `admin` | Keeps who administers the workspace, the database's record ([ADR-0244](../adr/0244-administrators-are-the-databases-and-the-first-is-made-by-the-operator-with-the-images-role-admin.md)): `admin grant <login>` makes a member an administrator, or lets a login in to be made one at its first sign-in, `admin revoke <login>` takes that back and never the last person who administers, `admin list` says who administers and whose grant waits. Writes to the database alone, then exits. | By hand, by whoever operates the image: for the first administrator, and where none is left. |

One role needs more than its row:

- `worker`: the clean-up of what time has ended (sessions, tokens, connection requests, uploads), the runs not heard from ended ([ADR-0041](../adr/0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md)) and the tasks long closed put away ([ADR-0029](../adr/0029-a-task-done-or-dropped-is-put-away-out-of-the-board-and-open-by-its-number.md)),
  and the reading of the organization at the git host where one is named ([ADR-0022](../adr/0022-who-is-in-is-the-consoles-own-record-and-an-administrator-keeps-it.md)) and the Workspace's directory at Google where it is connected ([ADR-0242](../adr/0242-the-workspaces-directory-at-google-is-read-with-a-grant-an-administrator-connects.md)),
  each told to the administrators after three hours of failing ([ADR-0243](../adr/0243-a-reading-of-who-is-in-that-fails-for-hours-is-told-to-the-administrators.md));
  the plugins' jobs and hooks, which carry what waits on the board to people away from it ([ADR-0071](../adr/0071-the-console-sends-no-notification-of-its-own-a-plugin-carries-them-out-of-the-board-and-back.md));
  and, with agent accounts, the note of a runner not heard from for five minutes and what the board tells its members, a notification for each member an event concerns and with it the wake of an agent account's runner, read from a cursor over the feed by the board's rules ([ADR-0157](../adr/0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md)),
  their briefings on the schedule, and the wakes an account kept for itself for a moment to come ([ADR-0145](../adr/0145-an-agent-account-wakes-itself-now-or-at-a-moment-to-come.md), [ADR-0085](../adr/0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md)),
  the transcript's partitions made ahead of their month ([ADR-0086](../adr/0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)),
  and a month's detached and kept once every session of it ended, or, left open, was last heard from, thirty days ago,
  by `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ([ADR-0230](../adr/0230-what-is-older-than-a-week-of-a-transcript-is-read-by-administrators-alone-and-older-than-thirty-days-in-the-database.md), [ADR-0231](../adr/0231-an-open-session-holds-its-own-month-alone-and-only-while-it-is-heard-from.md)).

The `api` and the `worker` each hold one worker thread of previews ([ADR-0287](../adr/0287-a-pictures-preview-is-drawn-by-the-console-in-a-thread-of-its-own-within-bounds-read-off-its-header.md)):
started when a picture's preview is first asked for, with an empty environment, it decodes a PNG or a JPEG with decoders written in JavaScript and draws one preview at a time, its picture weighed by its header first, within fifteen seconds before it is ended and another started, and ends after a minute with nothing to draw;
what it drew is kept in the process's memory, 32 MiB of it, and never in storage.
A flag (`WORKER_IN_PROCESS`) lets `api` run the worker loop in-process for a single-container install.
`GET /healthz` reports liveness and `GET /readyz` readiness (database reachable, schema at the expected version, workspace found).
On `SIGTERM` the process stops accepting work, drains what is in flight and exits within the grace period.
The exit codes and the probes are the process contract in [`deploy/README.md`](../../deploy/README.md#process-contract).

## Data and storage

PostgreSQL holds the workspace, the people, agent accounts among them, their teams, their sessions and the agents' tokens (hashed), an agent account's secrets (sealed), each with the host it belongs to, with the record of their accesses, the secrets offered to it (sealed while they wait) with what became of each,
its invitation (the hash of its code) and the accounts it holds elsewhere (their names, no secret), the categories, the projects with their members, their goals, the tasks, the runs with their reports, the comments on the tasks, the decisions with their files, the documents with their versions, the links between documents, tasks and decisions, the events, and what the plugins keep:
their installs, grants, sealed secrets, records, events and the times their jobs are due.
There is no job queue yet: the worker runs its schedules on timers.
The search over the documents is the database's own text search, on a column it keeps itself.
Identifiers are UUIDv7, except that events are numbered, since the feed is read from a point on; timestamps are `timestamptz`; events are append-only, written in the transaction of the change they record, and the commit notifies every process that listens (`pg_notify`), which is how the feed is live without any state outside the database.
Files a run hands in, files put in a comment or on a decision, and files attached to a document, go to the blob store under their content hash, and are read back at the project's one address for files, a decision's also at the decision's own,
for whoever the decision reaches outside the project ([ADR-0068](../adr/0068-a-decision-reaches-whom-it-is-addressed-to-wherever-it-is-and-a-plugins-reaches-the-managers-above-them.md));
one implementation of that port keeps the bytes in PostgreSQL, so that the smallest install has one dependency, and the other in a bucket through the S3 API, which the console signs its own requests to,
with one pair of keys from configuration or with the credentials the platform hands the container ([ADR-0018](../adr/0018-the-bucket-may-be-reached-with-the-credentials-the-platform-hands-the-container.md)),
and which reads from the rows what was kept there before the bucket ([ADR-0016](../adr/0016-the-bucket-is-reached-through-the-s3-api-with-the-consoles-own-signing-and-reads-what-the-rows-kept-before-it.md)).
With agent accounts it holds what is known of their runners and their signals, a record numbered per account whose writing notifies a channel of the accounts' own, so that one account's stream is woken and no reader of the board's feed is, their secrets,
sealed with the console's key as the pack tokens are ([ADR-0087](../adr/0087-an-agent-account-keeps-its-secrets-in-a-store-of-its-own-that-only-it-reads.md)), and, in a schema of its own, the runners' sessions and the transcript events,
append-only and partitioned by the month their session began, without foreign keys, the large payloads and the pictures in the blob store under that month ([ADR-0086](../adr/0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)), so that a past month is moved with the database's own tools.
The schema is documented in [`apps/console/README.md`](../../apps/console/README.md#data-model).

## Deployment

- **Locally:** `deploy/compose.dev.yaml` runs PostgreSQL; the console runs from the built output (`apps/console/README.md`).
  The image is built from `deploy/Dockerfile`, and CI builds and exercises it on every change.
- **On a cloud:** the same image as containers, a managed PostgreSQL and a bucket with the S3 API.
  [`deploy/README.md`](../../deploy/README.md) is the contract: the roles, the environment variables, the bucket and its keys, what a platform must provide (secrets at runtime, health probes, a stop timeout above the grace period, logs from stdout).
  The definitions of a particular deployment live outside this repository ([AGENTS.md](../../AGENTS.md), rule 8).
- **The smallest install** is [`deploy/compose.yaml`](../../deploy/compose.yaml): the image next to PostgreSQL on one machine, the worker inside the api, the files in the database and the packs in a directory, so that nothing of it needs the internet ([ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)).
  `deploy/install.sh` makes it on a host with docker, on the published image of a release, with a database password of its own making and signing in turned on once a provider is registered:
  by a person, or by the script itself with `--github-app`, which registers a GitHub App from a manifest with one press of a person signed in to GitHub and writes what GitHub hands back into the settings ([ADR-0171](../adr/0171-the-smallest-install-registers-its-github-app-from-a-manifest-with-one-press.md));
  and `deploy/bundle.sh` makes the one directory a closed network carries in, the images, the files, the command for the agents' machines with what it depends on and the digest of every file,
  from which the same script installs with nothing fetched ([ADR-0092](../adr/0092-the-image-of-a-release-is-published-and-the-smallest-install-is-made-from-a-bundle.md), [`deploy/README.md`](../../deploy/README.md#the-smallest-install-and-a-closed-network)).
- **The reference deployment is a skill,** `skills/deploying-a-console` ([ADR-0017](../adr/0017-the-reference-deployment-is-the-image-on-aws-behind-cloudflare-written-as-a-skill.md)):
  the image as tasks on AWS (ECS with Fargate) next to a managed PostgreSQL (RDS) and a bucket (S3), the secrets in a parameter store, the bucket reached with the tasks' own role and no key, reached only through Cloudflare's tunnel, whose connector runs beside the `api` container;
  a private deployment repository of the organization's own builds the image from a pinned release and rolls it out on every push, `migrate` first.
  Sized by the organization, from one person to a hundred, and priced before anything is made.
  `DATABASE_CA` carries a managed database's authority where a container can mount no file.
  The first deployment on an organization's own accounts (2026-10-11) held, and what it found went back into the skill.

## Stack

Inherited from the main repository, unchanged ([ADR-0002](../adr/0002-one-image-one-database-and-the-main-repositorys-toolchain.md)); this table records the decision, not what is installed:

| Concern | Choice |
|---|---|
| Runtime | Node.js 24 LTS, TypeScript 7, ESM only; pnpm pins itself and the runtime. |
| Monorepo | pnpm workspaces with a catalog, Turborepo, project references; packages compile to `dist/`. |
| HTTP | Hono on the Node.js adapter. |
| Command line | Node.js and the package's own code, no dependencies; shipped as the package's `bin`, a thin client of the REST API. |
| Validation | Zod at every boundary. |
| Skills | The main repository's packages, by version ([ADR-0031](../adr/0031-the-console-reads-a-pack-as-the-skillcdn-command-does-and-a-local-one-from-a-directory.md)): `@skillcdn/core` for the address scheme, the REST contracts, the results and the renderers of what a model is given; `@skillcdn/client` for the deployment's REST API; `@skillcdn/indexer` and `@skillcdn/reader` for a pack in a directory, read on the server as a deployment reads a commit. The browser never calls a deployment. |
| Database | PostgreSQL 18; Drizzle ORM on the `pg` driver; migrations are generated, reviewed SQL files that never leave the deployable. |
| Jobs | pg-boss, adopted with the first job; until then the worker runs schedules on a timer. |
| Blob storage | The S3 API, with the console signing its own requests and no SDK ([ADR-0016](../adr/0016-the-bucket-is-reached-through-the-s3-api-with-the-consoles-own-signing-and-reads-what-the-rows-kept-before-it.md)), on keys or on the platform's own credentials ([ADR-0018](../adr/0018-the-bucket-may-be-reached-with-the-credentials-the-platform-hands-the-container.md)); PostgreSQL rows for the smallest install. |
| Logging | pino, JSON to stdout. |
| Quality | Biome, Vitest, gitleaks. |
| Web | Vite + React, plain CSS with design tokens. The default UI is the package's composition. |
| Delivery | One multi-stage Dockerfile, non-root; CI builds and exercises the image on every change, and installs it from a bundle; the image of each release is published by the release workflow beside the package, at the package's version ([ADR-0092](../adr/0092-the-image-of-a-release-is-published-and-the-smallest-install-is-made-from-a-bundle.md)), and attested as built by it, with every image that is built from or run named by its digest ([ADR-0249](../adr/0249-what-is-built-from-and-run-is-named-by-its-digest-and-the-image-of-a-release-is-attested-and-checked-where-asked.md)); a deployment's own images and its rollout stay outside this repository. |

One concern needs more than its row:

- Delivery: The package is published by the release workflow through the registry's trusted publishing ([ADR-0007](../adr/0007-the-package-is-published-through-trusted-publishing-and-versioned-on-the-core-line.md));
  its major and minor are SkillCDN's, the one version of the main repository's packages it is built on, adopted one line at a time, and its patch its own ([ADR-0034](../adr/0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md)).
