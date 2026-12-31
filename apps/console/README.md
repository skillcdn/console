# apps/console

The single deployable of the console: the API people and agents talk to, the worker, the migrations, and the default UI, in one image whose container command selects the role, `api`, `worker`, `runner` or `migrate`, or `verify` or `admin`, which are run by hand ([ADR-0002](../../docs/adr/deploy.md)).
What it does and how its parts fit together is in [docs/architecture.md](../../docs/architecture.md); what to build next is in [docs/roadmap.md](../../docs/roadmap.md).

| Role | Command | Purpose |
|---|---|---|
| `api` | `node dist/main.js api` | Serves HTTP: the probes, signing in and who is signed in, the [REST API](../../docs/specs/rest.md) of the board with its live feed, which people's pages and agents' commands both work through, and the default UI from `WEB_ROOT`. Stateless. |
| `worker` | `node dist/main.js worker` | The schedules, each on a timer |
| `runner` | `node dist/main.js runner` | Runs the agent accounts whose settings say that they run at the console, all in one process and with nothing listening ([ADR-0380](../../docs/adr/runner-service.md)). A deployment starts it or does not. |
| `migrate` | `node dist/main.js migrate` | Applies pending migrations, then exits. With the word `reseal` (`migrate reseal`), no migration: seals again, under the current `AUTH_SECRET`, every value that only `AUTH_SECRET_PREVIOUS` opens, says how many of each kind and how many are left, and exits, `1` where one is left ([ADR-0127](../../docs/adr/deploy.md)). |
| `verify` | `node dist/main.js verify [<month>...]` | Checks the transcript of the months named, or of every month whose events are there, against the chains their sessions keep ([ADR-0090](../../docs/adr/transcript-and-usage.md)): a line for every session that does not hold, a last line with the counts, and exit code 1 where one does not. Reads, and changes nothing. |
| `admin` | `node dist/main.js admin grant <login>`, `admin revoke <login>`, `admin list` | Keeps who administers the workspace, the database's record ([ADR-0244](../../docs/adr/workspace.md), [the first administrator](../../deploy/README.md#the-first-administrator)), then exits. `admin workspace ...` looks after the workspaces of a deployment that holds several ([its words](../../deploy/workspaces.md#the-words-of-admin-workspace)). |

One of these needs more than its row:

- `worker`: its schedules are the sweep of what time has ended, the putting away of what was done or dropped long enough ago (ADR-0029) and of the transcript's months whose every session is past (ADR-0230), the ending of a run not heard from (ADR-0041),
  the reading of the organization at the git host where one is named (ADR-0022) and of the Workspace's directory at Google where it is connected (ADR-0242), each told to the administrators after hours of failing (ADR-0243),
  the plugins' hooks and jobs in hosts of its own, one a plugin (ADR-0238), and for the agent accounts the note of a runner not heard from, the board's wakes and the briefings (ADR-0085).
  A job queue arrives with the first job that needs one.

## Running locally

```sh
docker compose -f deploy/compose.dev.yaml up -d      # PostgreSQL 18 on 127.0.0.1:5433, the tests' on 5434, and a bucket on 7070
cp .env.example .env                                 # safe local defaults; set WEB_ROOT to serve the UI
pnpm build                                           # the server, and the UI into web/dist
pnpm --filter @skillcdn/console-app run start migrate
pnpm --filter @skillcdn/console-app run dev          # the api, restarting on change: http://127.0.0.1:11199
```

To work on the web app with its own reloading against that api, run `pnpm --filter @skillcdn/console-app run dev:web` next to it: Vite serves the pages at `http://127.0.0.1:11198`, with the package as it was built, and sends what the console answers itself (`/api`, `/auth`, the probes) on to the api.
A console is one origin: the git host sends the browser back to `PUBLIC_URL`, a session's cookie belongs to that host, and a write is taken from that origin alone, so while working this way `PUBLIC_URL` is the pages' address, `http://127.0.0.1:11198`, and the provider's callback is registered there.

To change how the pages look, `pnpm dev` is the console on this machine with the pages changing as their sources do, and nothing to configure:
the console of `pnpm dev:plugins` below, with its people, its plugins, its board of invented work and its flags `--port`, `--plugin` and `--keep`, listening on a port of its own behind Vite's development server (`src/testing/live-pages.ts`), which answers at `http://127.0.0.1:11200`, serves the pages from the package's sources (`packages/console/src`, the stylesheet included;
the web app's own configuration, which a custom console copies, is left as it is) with React's refresh and sends the rest on: the API with the event stream and the plugins' frames, signing in, the probes and the fixture's sign-in.
The console knows that address as its own, so signing in, a write and a plugin's frame work as on a deployment.
A rule of the stylesheet changed shows without the page reloading, a component changed is drawn again in place, and for what is no component, a word of a language pack, the page reloads by itself;
a plugin's frame is given the stylesheet from the sources as well, read when the frame is loaded, so that a rule changed in a part shows in a plugin's page once the page is opened again; what the server answers is as it was built, and shows after it is started again.
`/parts` there shows the tokens and every part of the pages by itself, a section for each row of the catalogue in `packages/console/src/styles/README.md`, with invented content and nobody signed in, in English and, at `/parts?lang=ko`, in Korean (`web/parts.html`, `web/src/parts.tsx`).
It is a page of this server alone: the build reads `index.html` and nothing else, so no build and no image carries it.
It is for this machine alone and takes no `--public-url`.
Vite runs there as the middleware of a listener of the console's own, never as a server of its own: Vite's server ends the whole process when its input ends, which the input of a process started in the background does at once.

Both start with the work of one invented organization, made once (`src/testing/preview-board.ts`): six people and nine agent accounts, one in every state an account stands in and at work in each way, five projects, one private and one empty, with tasks, goals, decisions, runs, comments and documents, so that every page has something to show.
`alice`'s front page holds a project at every size beside the example plugin's widget; `bob`'s shows one board at a glance.
With `--keep` the work is made the first time and kept.

Both `pnpm dev` and `pnpm dev:plugins` answer at one origin, `http://127.0.0.1:<port>`, and send a browser that came by another of the machine's names, `localhost` above all, on to the same path there (`oneOriginRedirect` in `src/testing/preview-plugins.ts`):
under `localhost` nobody would sign in, since the provider's answer and the cookie belong to the one origin, and every plugin's frame would stay empty, since a frame is served for that origin alone to show (`frame-ancestors`).
A tool that opens a local server by `localhost` unless told otherwise is told: Claude Code's preview reads `.claude/launch.json`, which starts `pnpm dev` and opens `http://127.0.0.1:11200`.
What one browser does shows in another at once there, the feed being woken as a deployment's is.

To look at the plugins' pages with nobody's provider, `pnpm dev:plugins` runs the console on this machine with the default UI, the example plugin enabled, the fixtures `leave` and `gate` installed and not enabled (so that the settings pages have a plugin to enable, with its capabilities, board project, secrets and roles) the plugins' hooks and jobs running in the process,
as `WORKER_IN_PROCESS` runs them in the `api` role, every two seconds and every fifteen, and the fixture's people, who sign in from the browser at the addresses it prints; its database is its own and goes when it ends (`src/testing/browser-console.ts`, which the browser tests run against too, and whose hooks `browser-console.int.test.ts` sees run).
It answers as the package's own version, so that the real `console` command signs in to it (`console login --url <its address>`), and serves the plugins' bundles uncached, since a plugin is rebuilt here under one version.
`pnpm dev:plugins --plugin <dir>`, once or more, installs beside them a built plugin of another checkout, laid out as the image lays one out (`package.json`, `console-plugin.json`, `dist/`), under its package's name and not enabled, so that a plugin's author looks at its pages here without a provider: the administrator enables it on the settings page.
A directory that is not a built plugin stops the console before it starts, with the reason.
`--public-url <origin>` is for a plugin that receives requests from outside, a webhook or a service sending the browser back:
the console listens on the loopback still, and `PUBLIC_URL` and the origin its own pages are known by become the address given, a tunnel's https origin, so that `ctx.endpoints.url` and `ctx.console.workspace().url` name it and a browser that comes through the tunnel is let in;
the sign-in addresses it prints then carry a secret of the run, since whoever reaches one signs in as that person, and what a person types into a plugin's page, a secret setting included, passes through the tunnel's provider.
`--keep` keeps the database (`console_preview` on the server) when the console ends and starts from it next time, for what cannot be made twice, a token rotated at first use; without it the database goes with the console.
A kept database is known to hold the invented work by its first project alone, so one in which the work was half made when something failed is dropped, and said, and the next start makes the work whole; only where the run began the work on it, a database that held no project when it started.
One that held a project then holds what the run did not make, a person's own or a run's from another checkout, which takes the same name on the same server: it is kept, and the run says how to start over (`drop database console_preview with (force)`, or no `--keep`).

The exit codes, the probes and what a signal does are the process contract in [`deploy/README.md`](../../deploy/README.md#process-contract).
Signing in is off until it is configured, and nothing above needs it; to try it locally, register a GitHub OAuth app with `http://127.0.0.1:11199` as its homepage and `http://127.0.0.1:11199/auth/gh/callback` as its callback, and set its values, `AUTH_SECRET` and `PUBLIC_URL=http://127.0.0.1:11199` in `.env` ([`deploy/README.md`](../../deploy/README.md#signing-in));
then make yourself its administrator with `pnpm --filter @skillcdn/console-app start admin grant <your login>`, once ([the first administrator](../../deploy/README.md#the-first-administrator)).
The tests need none of it: they sign people in through a fixture.

## Layout

```
src/
  main.ts        listens for a stop before the console is loaded, then role dispatch and exit
                 codes; nothing else
  roles.ts       the list of roles
  roles/         api.ts (the composition root: the unit of one database, which is everything
                 the role builds but the server, ADR-0360; the server; shutdown), worker.ts (the
                 schedules, a unit the same way), runner.ts (the agent accounts at the console,
                 ADR-0380), migrate.ts, reseal.ts (`migrate reseal`, the
                 step that ends a rotation of the deployment's secret, ADR-0127), verify.ts (the check of the
                 transcript against its chains), admin.ts (`admin list | grant | revoke`, the
                 operator's word on who administers, ADR-0244); each loaded only when selected
  transcript-chain.ts  what of an event is hashed, and how a session's chain folds (ADR-0090)
  config/        the only reader of process.env: schema, defaults, validation, NAME_FILE secrets
  logger.ts      pino, JSON to stdout, with the second fence of redaction; an error is logged by
                 its name, its codes, its statement and where it was thrown from, never with what
                 a statement was given
  http/          app.ts (the Hono app: probes, not found, errors; everything else registers on it),
                 error-body.ts (what a refusal is answered with),
                 auth.ts (signing in and out, who is signed in, and `Access`: who a request is for
                 and whether it may change anything), rest.ts (the REST API of the board, and the
                 names of what changed as server-sent events), changes.ts (what an event may have
                 changed, by name, and who may hear of it, ADR-0316), live-feed.ts (one look at
                 the board for every window of this process, for whoever waits for a decision's
                 answer and for what an agent account's streams wait for), rest-shapes.ts
                 (records as they are on the wire), server.ts (listening and the shutdown of the
                 listener), request-context.ts (an id, a client address and an access-log line per
                 request), client-address.ts (trusted proxies and forwarding headers),
                 client-version.ts (the command held to the versions the console takes, ADR-0025),
                 workspace.ts (the workspace as the API answers it), quotas.ts (how much of the
                 board a workspace, a project, a task or a person holds at once), points.ts and
                 protection.ts (what a request costs by its route, and how much of the process a
                 workspace, a member or an address may take, ADR-0366), pictures.ts and
                 kept-pictures.ts (a picture from elsewhere read through the console and kept a
                 while, ADR-0048, and the pictures the console keeps itself); the agent accounts'
                 routes: agents-rest.ts (the accounts and what their supervisors send them,
                 ADR-0084), agent-runner-rest.ts (what a runner asks and reports,
                 docs/specs/runner.md), agent-transcript-rest.ts (the sessions and their
                 transcript), agent-secrets-rest.ts (the secret store, ADR-0087,
                 with what is offered to it and the sign-ins approved, ADR-0331), words-held.ts
                 (what an agent writes looked through for a secret before its route, ADR-0398),
                 agent-invitations-rest.ts (the invitation and the setup it opens, ADR-0088) and
                 agent-guards.ts (who may ask what of a runner, its signals and its transcript);
                 pack-notes-rest.ts (the notes on the pack: left by anyone, read and closed by
                 whoever keeps the organization's skills, ADR-0178); preview-response.ts (a
                 picture's preview asked of a file's address, `?preview=`, ADR-0287)
  previews/      a picture's preview (ADR-0287): previews.ts (the service: the header weighed,
                 what was drawn kept in memory and what failed remembered, the queue, one worker
                 thread with its time), preview-worker.ts (the thread), draw.ts (decoding a PNG
                 or a JPEG within bounds, shrinking, turning, writing again; KINDS, the one list
                 of decoders); picture-size.ts beside it reads a picture's size off its header
  auth/          signing in and what follows from it: secrets.ts (sealing, under the secret and
                 read under the one before too, ADR-0127; token making and hashing), cookies.ts, login.ts (the round trip to the git host), ticket-login.ts (a workspace's sign-in at the front door of a deployment that holds several, ADR-0362), admission.ts (what either ends in: the account let in and written down, or refused), sessions.ts, connect.ts (an agent connecting with a code, ADR-0011), tokens.ts (the
                 tokens people make for their agents, scripts and consoles of their own, presented
                 as bearers), membership.ts (who may sign in, and whether a person is still in:
                 the domains and the organization the configuration names, the listings an
                 administrator made or the operator granted, and the person's own standing,
                 ADR-0022), administrators.ts (what the api says at start of who administers,
                 and `ADMINS` listed once, ADR-0244)
  db/            schema.ts (one file: drizzle-kit reads it), client.ts (the pool, opaque to the rest),
                 migrate.ts (applies migrations, reports whether the schema is current), queries/
                 (the only way to the data; projects.ts decides what a person may see and is in
                 each project; categories.ts the workspace's kinds of work, goals.ts a project's
                 roadmap, tasks.ts the board with its plan and its moments, event-order.ts
                 the order of the feeds: the lock a writer holds and the end a reader reads
                 to, ADR-0125, changes.ts what the stream of names reads of the events and who
                 of the people listening may hear of it, ADR-0316), listener.ts (a
                 connection of its own on the events channel and the agent accounts', made again
                 when lost), testing.ts (a database per test file; not compiled), control/ (the
                 control database of several workspaces, ADR-0363, behind a handle of its own:
                 schema.ts, which drizzle-kit reads into drizzle-control/, migrate.ts,
                 workspaces.ts the registry's rows, audit.ts the operator's record, meta.ts,
                 operators.ts who operates the deployment and their sessions,
                 reseal.ts the rotation's step over it, making.ts the lock one making holds, and
                 cluster.ts, what its role reads and makes of the server, each name it writes
                 into a statement drawn and never typed)
  jobs/          janitor.ts: the sweep of what time has ended, on a timer; eraser.ts: the
                 erasures whose day has come begun (ADR-0406) and those under way gone on
                 with, a step at a time in passes of a minute that no other job waits for
                 (ADR-0352); archivist.ts: a task done
                 or dropped and not touched for TASK_ARCHIVE_AFTER_DAYS put away, on a timer
                 (ADR-0029); organization-sync.ts:
                 the organization at the git host read whole on a timer, those who left
                 deactivated and those who returned reactivated (ADR-0022); directory-sync.ts:
                 the Workspace's directory at Google read the same way with the grant an
                 administrator connected (ADR-0242); runner-watch.ts: an
                 agent account whose runner was not heard from for five minutes noted, and the
                 transcript's partitions of this month and the next made, on a timer (ADR-0085,
                 ADR-0086); transcript-archivist.ts: a month of the transcript whose every
                 session ended TRANSCRIPT_PUT_AWAY_AFTER_DAYS ago detached, on a timer
                 (ADR-0230); run-closer.ts: a run open, not waiting for an answer and not heard from
                 for RUN_ENDED_AFTER_HOURS ended as abandoned, its task put back as the take found
                 it (ADR-0041, ADR-0114); board-wakes.ts: the feed read from a cursor for the agent
                 accounts, each woken by the board's rules, with the wakes an account kept for
                 itself raised at their moment (ADR-0085, ADR-0145), and briefings.ts: the wakes
                 from the schedule that same pass sends, the day's or the week's and the day's end,
                 and the round of whoever keeps the pack, once a night while a note is open
                 (ADR-0178, ADR-0262)
  plugins/       the plugins (ADR-0050, docs/specs/plugins.md): discovery.ts (what PLUGINS_DIR holds, read
                 as data and ordered by what each requires), host.ts (the parent's side of the plugin hosts,
                 one a plugin (ADR-0238): spawned under Node's permission model with an empty
                 environment, loaded, called, every message the plugin's whose host sent it, every call
                 on ctx decided here, restarted alone when it dies), frames.ts (what the parent and a
                 host speak in: frames read under a bound, a host that writes anything else ended),
                 context-gate.ts (the turns of the calls on ctx: four a plugin, half the pool a
                 process, ADR-0239),
                 plugin-host.ts (the child process: the plugin's worker thread, timeouts, memory bounds,
                 messages carried), plugin-worker.ts (the thread: hardened, the module loaded and
                 described, ctx as messages), protocol.ts (the messages and their bound), registry.ts (the plugins as the console holds them:
                 states, enabling with consent, settings, secrets, grants, the roles a person holds, a
                 command or a query run as a person, by its words parsed against the definition or
                 by name, its arguments resolved, with its event on the caller's run, an endpoint's
                 request as a person's or a webhook's, the plugins the rules name, and every call on
                 ctx decided by the capabilities consented to), roles.ts (who may use what, pure), paths.ts (what the
                 host may read: the plugins' directory, a plugin's own where it is linked in from
                 elsewhere, the console's code), upgrades.ts (the migrate role's upgrades of a plugin's records, run through the registry so that an upgrade has `ctx`),
                 records.ts (the record store: a collection's rules, the quotas, reads by role and
                 project, versions, links, files, export and purge), sql.ts (a plugin's schema and
                 login role: made, its password drawn at boot, its migrations applied as the role, its
                 statements run on the role's pool within the bounds, dropped on purge), sql-roles.ts
                 (who makes that role: the console's own user, or a port where several workspaces are
                 held), catalogue.ts (the packages read once for every workspace of a process, with
                 what their modules declare) and host-room.ts (the places a process has for hosts,
                 the idle one unused the longest ended for the next, ADR-0372), rate.ts (a bound
                 a minute by key: the webhooks a plugin takes, its outbound requests), skills.ts (a
                 plugin's skills as a pack of its own, located at its package and read as a local
                 pack), board.ts (the board as a plugin reaches it through ctx.console: by capability
                 and the console's policy, a person's call as the person, a job's or a hook's as the
                 administrator who enabled the plugin, what it makes marked as its, its own items
                 alone changed), outbound.ts (ctx.fetch: https to a host consented to, the address
                 resolved and pinned, a secret put in by the console, the bounds), frame-holds.ts (what
                 a plugin's frames hold beyond the bridge and how they are held to it, the one place that
                 knows how), dispatcher.ts (the
                 hooks: both streams from a cursor per plugin under a lock of its own, each no
                 further than its settled end, a few plugins
                 at once by the pool's size, at least once, retries with backoff, then a
                 plugin.failed event), told.ts (what a
                 board was told of a plugin that failed), retention.ts (the hourly sweep of what is past a
                 collection's retention), scheduler.ts (the jobs: every and at in
                 the workspace's zone, a lock per job, a failure told once an hour); the queries are
                 db/queries/plugins.ts and db/queries/plugin-board.ts, the routes
                 http/plugins-rest.ts (the plugins' routes, the frame document under its own
                 policy for the console's own origin and a loopback, the bundle's files under their
                 version, the stylesheet for frames); the api role runs the dispatcher and the scheduler with
                 WORKER_IN_PROCESS, the worker role otherwise, in a host of its own
  skills.ts      a project's pack as the board shows and reads it (ADR-0031): opened per request at
                 its address through a pack source, the project's own or the organization's; the
                 listing with each skill's page and URI, held per address for a minute; every read
                 answered as the pack answered it, with the pack's refusal beside the status
  hosting/       the agent accounts that run at the console (ADR-0380), for the runner role alone:
                 host.ts (what a process of the role is, one at work at a time), accounts.ts (who
                 of a workspace is to run, looked at every few seconds), account.ts (one account:
                 the package's runner, given rows in the place of a desk), consoles.ts (the other
                 consoles it is a member of, by the sign-ins in its secret store), sends.ts (a call of a
                 product's command: a folder, a home and an environment of its own, ADR-0386),
                 places.ts (how many calls at once), products.ts (the products' commands,
                 fetched and held to their integrity, ADR-0388), sign-ins.ts (a product's sign-in as the
                 role opens it, ADR-0386), linking.ts (one that a person makes at the product's page,
                 ADR-0387), sign-in-files.ts (one they bring as a file) and fetch.ts (the console's
                 API asked in the process, and a messenger at its own hosts alone)
  ports/         the interfaces the domain needs implemented: the clock, the identity provider's
                 side of signing in, the organization at the git host that says who is in, whether
                 an account operates the deployment a workspace is one of, the
                 blob store for the files runs hand in and the source of the credentials it signs
                 with, the pack sources a project's pack is opened from (a deployment, a directory)
  adapters/      their implementations: the system clock, the GitHub and Google providers and
                 what those share (upstream.ts: a bounded request and its reply), the GitHub
                 organization read through a GitHub App (github-organization.ts: a JWT the app's
                 key signs, the installation's token held until near its end, the members by
                 the account's id), the blob store
                 in PostgreSQL (pg-blob-store.ts) and in a bucket through the S3 API, signing its
                 own requests (s3-blob-store.ts, ADR-0016) with keys or with the credentials the
                 platform hands the container (container-credentials.ts, ADR-0018), made for a
                 place in it in one way (bucket.ts), the SkillCDN
                 deployment's side of the packs through @skillcdn/client (skillcdn.ts), and the packs
                 served from this machine, a directory read as a commit and kept as an index in
                 memory through @skillcdn/indexer and @skillcdn/reader (directory-packs.ts, ADR-0031)
  testing/       test support: the providers' side of signing in for a handful of made-up people,
                 the harness that wires the app for the integration tests, a test file's board
                 and the requests it makes of it (api.ts), the same with plugins on it
                 (plugin-console.ts), the console listening
                 for a real browser with the UI, the example plugin and those people
                 (browser-console.ts) and a test file's pages on it (browser.ts),
                 `pnpm dev:plugins` on it (preview-console.ts, with
                 what it is told on the command line and the one name it answers by in
                 preview-plugins.ts), and `pnpm dev`, the same with the pages served from their
                 sources by Vite in front of it (live-pages.ts), and a gateway in front of the
                 database that forgets its connections (gateway.ts); not compiled
  tenancy/       a deployment that holds several workspaces (ADR-0360 to ADR-0369), and, with
                 operator/, the only place that reaches db/control/: host.ts (the host a request names, read
                 strictly), registry.ts (the workspaces as a process holds them: in memory, read
                 again when told and on a timer), keys.ts (what a workspace's row keeps sealed,
                 drawn and opened), provision.ts (the making of a workspace, every right read
                 back), removal.ts (the taking away of one, every step run again until nothing is
                 found, ADR-0370), standing.ts (one kept unchanged, and served again),
                 opening.ts (the time it stood still taken out of its dates before that, ADR-0407),
                 export.ts (what of one is copied where, and its secret written to a file),
                 adopt.ts (a console of its own taken in where its database is),
                 check.ts and admin.ts (the operator's words after `admin workspace`),
                 units.ts (the units a process keeps, one a workspace in use: built on the first
                 request, closed when unused), front.ts (what answers every request: the
                 probes, then the host's workspace, or nothing), serve.ts (the api role over
                 them), roles.ts (the image's roles over a control database), rollout.ts
                 (`migrate` over every workspace, ADR-0369), unit-config.ts (one workspace as a
                 role reads a console), rotation.ts (the rotation of one workspace's own
                 secret), worker.ts (the jobs of the workspaces in use, and a pass over the
                 quiet ones), runner.ts (the agent accounts at the console, of every workspace,
                 one in use or with something waiting held), plugins.ts and plugin-roles.ts (the
                 plugins of a deployment as one workspace is handed them, and the roles made for
                 them, ADR-0372), front-door.ts (the origin of PUBLIC_URL: the provider's flow
                 run once for every workspace, ADR-0362), attempts.ts (what a browser remembers of
                 each sign-in it is in, ADR-0368), tickets.ts (the ticket it hands a workspace,
                 sealed and opened), operators.ts (`admin operator grant | list | revoke`),
                 makings.ts (a making begun from a page, its steps written as they are taken),
                 figures.ts (a workspace in numbers, over one short connection),
                 operating.ts (whether a member's account is an operator's, as a unit asks it),
                 operator-ports.ts (what operator/ is handed of all this), visitors.ts (whoever is
                 signed in to nothing at the front door, ADR-0368) and front-routes.ts (what answers
                 them under /front/v1: their workspaces, and the one an invitation makes)
  operator/      the pages of whoever operates such a deployment (ADR-0367): sessions.ts (their
                 sign-in at the front door), routes.ts (what answers under /operator/v1) and
                 ports.ts (what of a workspace it is handed: numbers, and no board)
  errors.ts      the base class of errors that cross a boundary, with their stable code
  version.ts     what the process calls itself
web/             the default UI: one page that mounts the package's composition, built by Vite into
                 web/dist, which the api role serves from WEB_ROOT with the package's
                 @skillcdn/console/web (the files of the build, and the page for every other path,
                 under a content security policy; what console serve serves a person's own with), with
                 the front door's own page beside it (front.html, a build of its own run second,
                 which only a deployment of several workspaces serves, ADR-0367); its
                 marks and icons come from @skillcdn/brand, SkillCDN's trademarks under the main
                 repository's trademark policy and not under the code's license (ADR-0013), and its Korean face
                 from the pretendard package, bundled by the build in subsets
migrations/      generated SQL and its journal, committed, shipped inside the image
drizzle-control/ the same for the control database of several workspaces (ADR-0363), a set of its own
```

## Rules

The rules for changing this workspace are in [`AGENTS.md`](AGENTS.md).

## Tests

A test file with a board names it once, at its top, and writes no set-up of its own:
`boardOf` in `src/testing/api.ts` makes it on a database of the file's own and ends it after the last test, `pluginsOn` in `src/testing/plugin-console.ts` makes it with plugins in the compiled host, and `browserOn` in `src/testing/browser.ts` listens for a real Chromium.
`leaveBoard` in `src/testing/leave-board.ts` is `pluginsOn` with two plugins at work on one board, which `src/http/plugin-board.int.test.ts`, `plugin-people.int.test.ts` and `plugin-calls.int.test.ts` each make for themselves.
`apiOf` answers what is asked of such a board: a request as a session, which carries the pages' origin on a write as a browser does, as a token, or as nobody; an answer read by its schema; and the accounts, runs and tokens a test begins with.
Whom a request is made as is part of what a test of a permission says, so it is written out at each call.

- Unit tests next to the code: the config module, the client address, the listener and its shutdown, the skills of the board, the deployment's side of the packs, and the packs served from this machine, read from an invented pack in a directory of the run's own.
- `src/http/app.int.test.ts` runs the app of the `api` role against real PostgreSQL: the probes in every state, the id and the address every request gets, the access log and what it leaves out.
- `src/every-route.int.test.ts` asks what holds on every route, of the routes as they are registered: where it changes something, a body larger than the route can hold is refused before it is read, and a request that carries a session comes from the console's own pages;
  and on all of them, a read as well, a request made for another person than the session's is refused, and `src/http/points.ts` says what a request costs.
  A new route is held to all four without a line there, or is named there with why it is not; one that takes every method is named in `points.ts`, and so is one that costs far more than a row read or written.
- `src/kept.int.test.ts` holds the page of what the console keeps to the database ([ADR-0347](../../docs/adr/pages.md)): every table of the console's schemas, read from the catalog, stands under the rows of `/kept` that say what it holds of a member, or under why it holds nothing of one, so that a new table fails until it is placed.
  A column the page leaves to the specification of a removal stands there with the words that say it.
  So does every column of a table that keeps facts of a member, which is each but those of what a member writes and of what a plugin keeps, and every cookie the console leaves in a browser.
- `src/erasure.int.test.ts` covers erasing a member ([ADR-0352](../../docs/adr/workspace.md)): it fills every table for a person and an agent account, erases, and searches every column of the database for what named them, so that a column that refers to a member is said to go or to stay before the test passes.
  `src/erasure-net.int.test.ts` holds that fixture to the writers: every route that changes something, of the routes as they are registered, and every job is acted out by a person and by an agent account, through an agent whose name is searched for too, or is named there with why it is not, so that a route or a job added later fails until it is placed.
  It compares every row of the database before a member is taken out and after they are let in again as well, so that taking out loses nothing.
  `src/erasure-waits.int.test.ts` covers the seven days before one ([ADR-0406](../../docs/adr/workspace.md)): asked for, called off by a press or by a way back in, begun on its day by the worker, and at once where that is said.
  `src/erasure-steps.int.test.ts` covers an erasure as the job of steps it is: windows made small, a step that waits for a lock while people sign in, a deadlock, a store that is slow, away or never answers, the files that were sent to the account, and the worker's passes.
  `src/erasure-names.int.test.ts` covers whose names go: a name two members carry, the agents of a run somebody else ended or took over, and requests under way as their member is erased.
  Every place that inserts a row kept for a member is found in the sources (`src/testing/kept-writers.ts`): `src/db/kept-writers.test.ts` fails on a new one, a second one in the same function too, until it says there how it is held, by a name the test of the names asks it by for a member who was erased, or why it can write nothing of one.
  It fails as well on an insert whose sources do not say which table by its own name in the schema: into a value that holds one, or by the table's SQL name.
  `src/erasure-edges.int.test.ts` covers the rest one by one: lines of before the feed said ids, what the console told other accounts, a month that is not there, and the writers of an agent account's session.
- `src/bounds.int.test.ts` covers how many of each thing there may be at a time, and `src/guards.int.test.ts` who may not where a thing is shown to more people than may change it.
- `src/auth.int.test.ts` covers signing in through fixture providers, a git host and a Workspace:
  the round trip, the sealed cookie, where a browser may be sent back, what did not complete and why, a login nobody let in, an administrator the operator granted, sessions and their end (sign-out from the console's own pages only, time, deactivation, and the way back in by a listing), the past sign-ins a session leaves by how it ended (ADR-0256), and a deployment where nobody signs in.
- `src/adapters/github-organization.test.ts` covers the organization read through a GitHub App against a fake host: the JWT the app's key signs, checked with the public half of a key pair the test makes; the installation's token asked for, held, and asked for again near its end;
  the members a page at a time by the account's id; which account a member's login is, read from the one answer that says it is a member, with one invited and not yet in as nobody, a name another account came to carry never asked after, and what the host makes up refused as such; and each refusal by kind.
- `src/agent-first-sign-in.int.test.ts` covers what the first sign-in of an agent account is held to at a git host ([ADR-0126](../../docs/adr/agent-accounts.md)), with a fixture organization:
  the account bound to the host's id when it is added, the same name under another id refused, the account still bound after it changed its name, an account the organization does not have let in only once it does, one added while the host could not be asked,
  a member found by the account they already are, and a member of another account, last seen here under the name, left as they are when the account the host names is added, with `convert` too and where their listing still spells the name.
- `src/adapters/github-login.test.ts` and `google-login.test.ts` cover the adapters against a fake `fetch`: what each sends, what it reads, and what it refuses.
- `src/adapters/skillcdn.test.ts` and `src/skills.test.ts` cover the organization's skills: the deployment's overview read as the contracts say, what each state and each failure becomes, and the answer held for a while and asked for again.
- `src/adapters/s3-blob-store.test.ts` covers the blob store in a bucket against one in memory that checks the signatures: the signing against the examples the API's documentation publishes, what is sent, what is checked of what comes back, what each refusal becomes, and that each request is signed with what its credentials source answers now.
  `src/adapters/container-credentials.test.ts` covers the platform's credentials endpoint against a fake: what is asked and when again, the authorization sent from a value or a file read each time, what is kept while the endpoint is away, and what is refused.
  `src/adapters/s3-blob-store.int.test.ts` runs it against the store of `deploy/compose.dev.yaml`, or wherever `TEST_S3_URL` points (`http://<access key>:<secret>@<host>:<port>/<bucket>`):
  bytes kept and read back whole, the rows read for what was kept before the bucket, a place in it emptied of a thousand files and of nothing beside them, bytes that are not their hash's refused, each refusal named, and a file handed in through the REST API kept there and read back, with `503` while the bucket refuses the console.
- The REST API, every answer parsed with the package's schemas, a file by what it is about:
  `src/rest-projects.int.test.ts`: who may ask and change; projects made, listed as each person may see them, configured by an owner, signed in or through their agent's token, and never by a member, their members added, changed and removed, and an administrator as owner of every one; a project's feed and the workspace's own; the quotas; and what is put away;
  `src/rest-board.int.test.ts`: tasks and decisions through their whole life, numbered and found per project, what is refused and why, the discussion on a task, and the categories; `src/rest-plan.int.test.ts`: the schedule, the roadmap and a person's plate; `src/rest-documents.int.test.ts`: the pages and the rules;
  `src/rest-tokens.int.test.ts`: tokens made and removed on the console's own pages only, presented as bearers with no origin needed, naming the agent on what they do, refused when they are nothing, removed, expired or no longer a member's, and bounded;
  an agent connecting with a code: begun as nobody, seen and approved or denied by a person signed in, claimed with the secret once, refused with a token or from elsewhere, and an administrator's sight of everyone's tokens;
  `src/rest-people.int.test.ts`: roles and the reporting line, who is in, the teams, and who sees whom ([ADR-0035](../../docs/adr/workspace.md)): a project open to the workspace listing everyone, the people narrowed to those one shares a project with, the lookup by login, and the workspace's settings;
  `src/rest-packs.int.test.ts`: the skills, none without an address, the organization's with one, a project's own when it names one, and a private pack connected with a code ([ADR-0036](../../docs/adr/pack.md)), against a fake connector.
  The describes of one file share one database and run in order: a describe that changes roles, a project's visibility or its members leaves them so for the ones after it, so a test sets what it needs and puts it back in a `finally`, and a new describe goes at the end.
- `src/runs.int.test.ts` covers an agent at work through the REST API with its token, as the command line drives it, in a project:
  taking a task by its number, reporting and handing in, asking and being answered while a read of the decision waits, finishing, what is listed as one's own, what is not its own, what another project does not find, the task's history naming the agent on everything the run did to it, a person giving up on a run as themselves,
  a failed run putting the task up for review and one given up putting it back as the take found it, and files handed in: kept once by their hash, read back by whoever may see the project with the headers that keep them from running, and refused when empty, a path, over the limit, on another's run, on another project's or on one that is over.
- `src/cli.int.test.ts` runs the package's `console` command against the app with no socket: the whole of an agent's work from taking a task to finishing it, with a person deciding meanwhile; the project named by the environment or the directory, listed, and refused when it is not the person's to see; the command connecting with a code a person approves; and what the command refuses.
- `src/live.int.test.ts` covers the names of what changed as server-sent events, with a listener on the database's channel as a deployment has: what a window is told as it changes and what it is greeted with, that whoever may not see a thing is sent nothing, that a stream ends with what let its reader in, and how many one may hold.
- `src/db/db.int.test.ts` covers the data model, and `src/db/client.int.test.ts` the pool: what it bounds, a connection that dies without a word, which fails what was asked on it and is used by nobody after, and a pool whose holder may wait no longer, which is cut off with its sessions at the server.
  Every test file has a database of its own; tests inside a file share it.
  `src/db/indexes.int.test.ts` covers the indexes `migrate` builds beside a running console (ADR-0285): built after the migrations, built again where a build left one not valid, left alone once there, said where one could not be built, built with a writer under way waited for and a new one never held, and built once by two runs at the same time;
  and one on a partitioned table, gone on with from where a build ended, and on a month made since or brought back.
  `src/db/queries/transcript-turns.int.test.ts` covers what a page of an account's turns costs the database, counted in its blocks and never by a clock: what the page holds, whatever came before and after it (ADR-0233).
  `src/db/event-order.int.test.ts` covers what the order of a feed rests on in PostgreSQL ([ADR-0125](../../docs/adr/live-pages.md)), and `src/db/transcript-months.int.test.ts` the partitions of a month of the transcript.
- The agent accounts, each file by what its first line names: `src/agents.int.test.ts` (the account, its manager and its supervisors, ADR-0084), `src/command-session.int.test.ts` (the command signed in as the account itself), `src/agent-invitations.int.test.ts` and `src/agent-onboarding.int.test.ts` (the invitation and the setup, ADR-0088;
  the onboarding, the console's first message to an account, ADR-0181), `src/agent-runner.int.test.ts`, `src/runner.int.test.ts` and `src/runner-bounds.int.test.ts` (the runner's routes, a runner and the console together,
  and what a runner writes within an hour, ADR-0085 and ADR-0132), `src/agent-writers.int.test.ts` (who wrote at a messenger, ADR-0164), `src/agent-transcript.int.test.ts` (the sessions and their transcript, ADR-0086),
  `src/agent-work.int.test.ts` (what an account is at, ADR-0332), `src/costs.int.test.ts` (who answers for what an account may not do on its own word, member by member, ADR-0374),
  `src/transcript-age.int.test.ts` (who reads an event by its age, and the months the worker puts away, ADR-0230), `src/agent-secrets.int.test.ts` (the secret store, ADR-0087),
  `src/words-held.int.test.ts` (a secret in what an agent writes, ADR-0398, each route walked in `src/workspaces-isolation.int.test.ts`), `src/agent-secret-approvals.int.test.ts` (the sign-ins approved, ADR-0331),
  `src/board-wakes.int.test.ts` and `src/briefings.int.test.ts` (whom the board wakes, and the briefings), and `src/workspace-services.int.test.ts` (the services a workspace's agents work with, ADR-0089).
- The plugins: `src/plugins/*.int.test.ts` cover the host, the record store, the dispatcher, the scheduler and a plugin's schema of its own, as the console's own user and as one that is no superuser;
  `src/http/plugins.int.test.ts` and the `src/http/plugin-*.int.test.ts` beside it cover the plugins' routes: installs with their consent, a command by its words, records, events, the board through a plugin, a secret kept per key, and the headers of the frame;
  `src/http/plugin-roles.int.test.ts` what a role in a plugin opens and what it does not, on every way in, and `src/http/plugin-lifecycle.int.test.ts` a plugin that does not load, one that requires another, what it runs as it is enabled and disabled, and one that is on and whose package is gone.
  `src/plugins/outbound.test.ts` and `src/adapters/pinned-https.test.ts` cover a plugin's requests to elsewhere: the hosts it named alone, the address looked up once and held to, and the whole of a request within its time.
- `src/admin-grants.int.test.ts` covers who administers ([ADR-0244](../../docs/adr/workspace.md)): the words of the role `admin`; the first administrator granted before anyone signed in, and the grant used up at the sign-in;
  granting one signed in already, taking it back, and refusing to take the last administrator away, a person or an agent account; a grant taken back that lets nobody in; a login the organization let in made an administrator by its grant; and `ADMINS` listed once, whatever the restarts.
  `src/last-administrator.int.test.ts` covers the last one taken out by the organization's own word, and what the log then says.
- `src/workspace-name.int.test.ts` covers what an administrator calls the workspace ([ADR-0035](../../docs/adr/workspace.md)): read by everyone at once, on the feed, not lost to another at the same moment, and standing until the configuration says another; `src/operator/operator.int.test.ts` the same of a workspace among several.
- `src/roles/units.int.test.ts` builds two units of the `api` role and two of the `worker` role in one process, each over a database of its own ([ADR-0360](../../docs/adr/workspaces.md)):
  both answer from their own database, one is closed while the other serves, and the server holds no session at the closed one's database; a unit that cannot be built ends the pool it made, an `api` whose port is taken all it opened, and a request on a connection that died without a word is answered; and a worker's jobs begin while an erasure waits at its step.
  A role told to stop while the board's tables are held ends within `SHUTDOWN_GRACE_SECONDS`, the `api` with a request that waits, the `worker` with its first pass and the `runner` with its first look, and leaves nothing waiting at the server; `src/stop.test.ts` holds that rule by a clock of its own, and `src/main.test.ts` that the process has ended with it, over a server that never answers.
  An `api` that does the worker's work tells its jobs as the signal comes, whoever still holds a connection to it, and each role hands its plugins the end of its grace: `src/plugins/sql-processes.int.test.ts` holds that a plugin's sessions are ended then, in a migration too.
- `src/tenancy/provision.int.test.ts` makes workspaces at a real server as a control database's role that is no superuser ([ADR-0364](../../docs/adr/workspaces.md)):
  the role and the database under one name drawn at random, every right read by the server's superuser, the role of one workspace refused at another's database and at the control database, which makes no role of its own and lets nobody into its own database;
  its database copied from `template0` while another's role sits at `template1`, and read the moment it is there, closed until `PUBLIC` holds nothing on it;
  a making that stops, left `making` and finished by the same words, under a corrected login too, which is then the one listed; two at once, of which one makes, and one that lost its lock, which lists nobody; the deployment's own host refused;
  a server it is refused at, a superuser's role among them; and the words `admin workspace list` and `check`, the check finding each thing undone, a role the registry does not name let in among them, and holding again once what its lines say was run.
  `src/tenancy/provision.test.ts` holds what a server must be before anything is made at it, and that one which does not answer in time is told as that; `src/tenancy/keys.test.ts` the address made for a workspace from the control database's,
  and `src/db/control/cluster.test.ts` that a refused statement is said by the server's code and words, never by the statement or what it carries of a password.
  `src/tenancy/registry.int.test.ts` covers the registry a process holds: by host, on a change told, on its timer, thousands of hosts that name nobody answered with no query, and the control database away and back, or silent;
  `src/tenancy/host.test.ts` the host a request names, and `src/tenancy/admin.test.ts` the operator's words, each with what a stranger could write; `src/tenancy/roles.int.test.ts` the image's roles over a control database.
  `src/tenancy/unit-config.test.ts` covers one workspace's configuration as a role reads it: its own database, secret, name, origin and place among the files, and no credential of a provider or of the deployment;
  `src/tenancy/several.test.ts` the two bounds a rollout and the worker work within, a few at a time and in the order given.
  `src/tenancy/rollout.int.test.ts` runs `migrate` over workspaces at a real server ([ADR-0369](../../docs/adr/workspaces.md)): one whose database takes no connection is left behind and named while the others are migrated,
  the run after it, by two at once, migrates it whole; one left behind has the schema its database holds written into its row, and nothing where another run holds its migrations' lock;
  the target is moved before the workspaces are read, and the image before, run after this one's rollout, migrates nothing, writes nothing and makes no workspace;
  one whose run began before it, and waited for a workspace's migrations while the later one brought it further, writes nothing of that workspace;
  and a making is refused by a build that is not the rollout's, or stays half made where a rollout began meanwhile.
  `src/tenancy/removal.int.test.ts` takes workspaces away at a real server and a real bucket ([ADR-0370](../../docs/adr/workspaces.md)): what a deletion leaves is looked for over the whole server, the whole control database and the bucket;
  one killed between any two of its steps is finished by the same words, and says meanwhile what is left; what could not be taken away is said; and a file that arrives late is found; one is suspended, closed and served again whole; and one is deleted only once it is closed, thirty days after unless the words say at once.
  `src/tenancy/standing.int.test.ts` says those words over a workspace that a process serves, asked over a socket: read and not changed while it is suspended, opened by nobody while it is closed, whole again after either, and nobody's name once it is deleted, with nothing kept of a file that was still coming in.
  `src/tenancy/still.int.test.ts` opens workspaces that were closed forty days ago ([ADR-0407](../../docs/adr/workspace.md)): sign-ins, tokens, runs, runners and whoever waits to be erased go on from where they were, and nothing that had ended comes back;
  the time is taken out once, whether the word is said twice, by two at once or after it was cut off, and where the workspace's database cannot be asked nothing is opened.
  `src/tenancy/export.int.test.ts` copies a workspace out with a person's work, an agent account's and a file in it, and starts a console of its own on the copy by the steps of [deploy/moving.md](../../deploy/moving.md), its objects copied by the list the export wrote: the same rows and files, the session, the tokens and the sealed secret read there; and what an export refuses.
  `src/tenancy/adopt.int.test.ts` takes consoles of their own in: the same work read of the workspace, nothing in it anybody else's, and nothing left in it run by anybody who may do more than its own role, however it lies there;
  one killed after each of its steps goes on by the same words; one nothing was taken from yet is given up and runs on; and every refusal, with no row written, a bucket that lacks a file of each kind in turn among them.
  `src/tenancy/words.int.test.ts` says the words of one workspace over two: its secret turned, its values sealed again and the one before forgotten while the other's values still open, that one kept for as long after every turn;
  one whose database is behind the build's schema refused before a value is read, and one half made or being taken away worked on by no word;
  `verify` and `admin list`, `grant` and `revoke` with the workspace named and refused without, and the operator's record without a login.
  `src/tenancy/worker.int.test.ts` runs the `worker` over three workspaces, reading what a job did from each one's own database: the awake one keeps its jobs, the quiet one gets its pass and no pool, and in the suspended one an erasure goes on, who is in it is told, and nothing else runs, as in a closed one until no erasure is left, and one whose day has come is begun in neither;
  a quiet one's pass waits for its erasures, and no longer once it wakes or the worker stops, and a suspended one's likewise;
  a notification wakes one at once and ten minutes of a clock the test moves put it back; one whose database is away keeps no other waiting; one whose database is behind the build's schema gets no job, whatever its row says, and neither does one that is not held apart from the others;
  the front door is told of each who is in that one, and lists it to nobody else; and no session is left once it is closed.
  `src/tenancy/worker-starts.int.test.ts` holds how it starts and ends the jobs of many at once, over rows of the registry that name one real database and a stand-in for the jobs:
  four starts at a time and four quiet ones a pass, a workspace read again when its turn comes, as many kept at once as a process may and the others passed over, but not one that woke before its pass;
  a failed start left for a while or until its row changes, the order a closing ends things in, and nothing built after it was asked, nor for a workspace suspended or changed, while the worker still asked its database whether it may.
  `src/tenancy/serve-worker.int.test.ts` has the `api` do that work (`WORKER_IN_PROCESS`) over two workspaces it serves: their jobs run in its process, one asked something keeps them, none is run where it is not told to, and it ends with the pass under way and no session left;
  with a workspace's tables held it ends within its grace, as the `worker` does, and the next process does what it was cut off from.
- `src/tenancy/serve.int.test.ts` runs the `api` role over a deployment of three workspaces and asks it over a socket, naming a host ([ADR-0361](../../docs/adr/workspaces.md)):
  each host answered from its own database as its own role, one build for many first requests, a unit closed when unused and when the process keeps as many as it may, a suspended workspace, one taken away under an open stream, one behind the schema and one whose role reaches what is not its own refused alone;
  the headers a stranger sends, a proxy's forwarded host, the control database away, a start before `migrate`, and no session left at any database after the shutdown.
  `src/tenancy/plugins.int.test.ts` runs one plugin in several workspaces of one process ([ADR-0372](../../docs/adr/workspaces.md)), `src/testing/fixtures/plugin-kiosk`, which keeps, asks, is asked and may be told to fall:
  its settings, records, tables, files, answers, webhooks, hooks, jobs and notices each its own workspace's, a flood or a crash in one with the other answering meanwhile, and one that disables it;
  `src/tenancy/plugins-rollout.int.test.ts` a rollout to its next version, and `src/tenancy/plugins-ending.int.test.ts` that nothing is left of a workspace taken away and that none of its hosts is up while one is suspended, in use or not, each with workspaces of its own (`src/testing/kiosks.ts`).
  `src/tenancy/plugin-roles.int.test.ts` holds the roles such a plugin signs in as, refused at another workspace's database and at the control database;
  `src/plugins/host-room.test.ts` and `src/plugins/host-on-demand.int.test.ts` the places a process has for hosts, without a workspace and with real ones.
  `src/tenancy/units.test.ts` and `src/tenancy/front.test.ts` hold the same rules without a database, over units a test makes.
- `src/workspaces-isolation.int.test.ts` knocks at one workspace as everybody of another ([ADR-0371](../../docs/adr/workspaces.md)), two of them seeded alike over real databases and served by the `api` role:
  every route the process registers, asked with every kind of sign-in of the other's, and for each thing of the other's it can name by a path, a query or a header, once the other asked for it itself, answered as a made-up sign-in and a made-up id are, with the other's whole database the same after;
  every route of the front door, asked by a visitor who is in the one workspace alone and by one who is in none, with no word of the others; a picture known by its bytes;
  a query that leaves its condition out, run over every table through a workspace's own handle, and that handle's role at the other's database; the live feed, a runner's signals, the lines each logs and the previews, which one thread draws for both; the host, in every spelling, and one that changes hands; and the worker's jobs over both.
  What a route is asked with is in `src/testing/workspace-routes.ts`, and what each workspace holds in `src/testing/workspace-seed.ts`: a new route that names a thing by a parameter of a new place or by a new word of its query, or that changes something, is given its line there, and the test says so where it is not.
  What a header stands for, what reads a query past what its route declares, and the kinds of sign-in are lists in `src/testing/ways-in.ts`, which `src/http/ways-in.test.ts` holds equal to what the sources read: a new header, a new cookie or a new token fails there with what to add.
  A read whose answer says nothing of the workspace that gives it fails too: it is given something of its own in the seed, or `anyones` with why.
  What a body names by an id, or by a word a query has too, is found in the package's schemas as the routes read by them (`src/testing/workspace-bodies.ts`); a field that names a thing by a new word is for whoever adds it to put into that line, and nothing says so where it is not.
  `src/workspaces-share.load.int.test.ts` measures what one workspace waits for while another is asked without pause: `pnpm --filter @skillcdn/console-app run test:load`, apart from `pnpm check`, since what it says depends on the machine.
- `src/tenancy/boundary.test.ts` and `src/tenancy/module-state.test.ts` read every source the process loads for what could go round the wall between workspaces ([ADR-0371](../../docs/adr/workspaces.md)):
  the control database, the registry or the units named from outside `src/tenancy/`, as an import or a type, and what a module keeps at its top (`src/testing/module-state.ts`), which is named there with its reason or fails, as does whatever is written to, bytes among it.
- `src/tenancy/operating.int.test.ts` has a member erased at once in a workspace of several ([ADR-0406](../../docs/adr/workspace.md)): by an administrator who operates the deployment, signed in themselves, and by nobody whose grant is unused, taken back or another's, who holds a sign-in made for that account, or while the control database is away or silent.
- `src/tenancy/front-door.int.test.ts` signs people in through the front door at two workspaces, each over a database provisioning made, with browsers that carry their cookies from hop to hop ([ADR-0362](../../docs/adr/workspaces.md)):
  the refusals of a ticket sealed for another workspace, read before, presented without the cookie of the browser that asked, past its minute, sealed under the deployment's own secret with no row the front door left for it or over the row of one it issued, sealed with a workspace's own secret, and of another provider than its browser asked for;
  the rows of the tickets issued, one spent once among readings at once, none past its end, and the ended ones let go of a hundred a call;
  a workspace not served, a page to come back to that leaves the workspace, a provider's answer in another browser, a person not listed, the same person at both, the command's sign-in, and no ticket in any line logged.
  `src/tenancy/tickets.test.ts` covers the ticket by itself, opened under the deployment's secret and the one before and under no other, and the length of what names its row, and `src/tenancy/front-door.test.ts` and `src/auth/ticket-login.test.ts` what a stranger's request costs each side: no query of any database, one look in memory at most, and no row but for a provider's flow that succeeded.
  The first counts who is in a workspace while a sign-in is finished there: one from before the provider is asked, and nobody once the browser is answered, however it ends.
  It also holds the front door to the provider a sign-in began at, to the ten minutes its own cookie names, and, while a secret is replaced, to who is signed in on each of the ways a sign-in passes between processes on two configurations.
  `src/tenancy/sign-in.int.test.ts` signs people in as the image serves it, the `api` role over two workspaces asked over a socket by browsers that keep their cookies by host:
  the deployment's own host answers as the front door and as nothing else, each unit reads its own tickets, a session is one workspace's, and the front door's lines say where a request came from and no ticket;
  a ticket the deployment's secret sealed and the front door did not issue signs nobody in, over the row of the forger's own sign-in too, nor one sealed under the secret before while a rotation lasts;
  a sign-in at the provider when the process is told to stop is finished, and its ticket read by another process;
  and a suspended workspace lets in whoever it has written down, writing the session and nothing else of them, and nobody new, whose sign-in leaves no person, listing or event behind.
- `src/operator/operator.int.test.ts` runs the operator's pages' routes as the image serves them ([ADR-0367](../../docs/adr/workspaces.md)): the grant from the image's words, the session, its twelve hours and its end with the grant;
  one answer for a stranger, a made-up cookie and a workspace's own administrator, a write from another origin refused, and the operator's cookie opening nothing at a workspace;
  no word written in a seeded workspace in any answer or in the log; and the limits, an administrator, a making watched to its end, its numbers beside another's and a change of address, each in the record under the operator's login.
- `src/tenancy/front-routes.int.test.ts` runs the front door for whoever is signed in to nothing, as the image serves it ([ADR-0368](../../docs/adr/workspaces.md)): a list of their own workspaces and of nobody else's, a word of who they are that opens nothing anywhere;
  an invitation made, read once and taken back, one workspace of it whoever asks twice at once, a making gone on with by whoever began it alone, the labels that are not to be had, and a server with no room.
- `src/tenancy/boundary.test.ts` follows the imports of `src/operator/` and fails where they reach a board's queries.
- `src/db/control/control.int.test.ts` covers the control database ([ADR-0363](../../docs/adr/workspaces.md)): its own migrations and their lock, a board's database refused, the record no row of which is changed or removed, the rotation of what it keeps sealed, that of one workspace's secret compared with what its caller read,
  and the rollout's target: moved forward only, and what a rollout and a making wait for of each other;
  `src/config/workspaces.test.ts` the configuration of the mode, one database or a control database and never both, the form the control database's address is held to, and a single console read as before.
- `src/hosting/` covers the accounts that run at the console ([ADR-0380](../../docs/adr/runner-service.md)): `accounts.int.test.ts` runs them with the package's runner over the console's own API, the product a stand-in:
  who runs, who waits and why, one conversation over the end of a process, a rest in a quiet workspace, and that of two processes one alone writes and hands on.
  `sends.test.ts` holds every call to its own account's sign-in, folder and environment, whatever goes on beside it and however it ends; `products.int.test.ts` what is fetched as a product's command and what is refused, from a registry of the test's own;
  `host.int.test.ts` and `src/db/runner-lock.int.test.ts` one process at work at a time, whatever becomes of its lock; `places.test.ts` whose turn it is, and `fetch.test.ts` how a runner asks; `src/adapters/public-fetch.test.ts` where another console an account names is asked, and where not.
  `src/agent-moves.int.test.ts` covers a move from the press to the first word there ([ADR-0412](../../docs/adr/agent-accounts.md)): who asks, what the account says of it, when the worker makes it, and what ends it.
  `sign-ins.int.test.ts` holds each account of two workspaces to its own product's sign-in, whatever fails between, a renewal that races another among it, and what is told of an end;
  `linking.int.test.ts` a sign-in at a product's page, from the link to the files, `sign-in-files.test.ts` one brought as a file, and `src/http/product-sign-ins.int.test.ts` who may link one and what is answered of it.
  `src/roles/runner.int.test.ts` runs the role as the image does, and `src/tenancy/runner.int.test.ts` over the workspaces of a deployment, each account answered by the API of its own.
- `src/http/agent-environments.int.test.ts` covers the sign-ins of an agent account for the environments it works in ([ADR-0390](../../docs/adr/runner-service.md)): who makes and ends one, what it opens and until when, and that no list of sign-ins holds it.
- `src/roles/migrate.int.test.ts` covers the `migrate` role with a plugin in the image, and `src/roles/reseal.int.test.ts` a console while its secret is rotated ([ADR-0127](../../docs/adr/deploy.md)).
- `src/pack-notes.int.test.ts` covers the notes on the pack and who keeps it ([ADR-0178](../../docs/adr/skills.md)): a note left by a person, through an agent and for a job no skill fit, telling nobody; who reads everyone's and who their own, and that a project is named only to whoever may see it;
  the keeper named by an administrator alone; a note closed once, and taken back by its author; the round's wake by a clock the test moves:
  once a night while a note is open, within its hours and past midnight, held back while an allowance is short or called near its limit, by the week of one model only where the account runs with it,
  at rest after three in a row that met no note left or closed ([ADR-0262](../../docs/adr/skills.md)), and never for a person or for nobody; and what a keeper who is no administrator reads:
  no note on a pack a project names for itself unless they may see the project, in no listing, no count, no close and no round, a member a note names only where they may see them, the bound on what one member leaves within an hour, and a note on a skill the console itself ships, by its name.
- `src/picture-size.test.ts`, `src/previews/draw.test.ts` and `src/previews/previews.test.ts` cover a picture's preview ([ADR-0287](../../docs/adr/documents-and-files.md)) with pictures drawn in the tests (`src/testing/picture-pixels.ts`):
  the header read and what lies in it, a picture fifty thousand pixels a side refused with no decoder handed it, data or a profile that inflates past its bound, an image not the size its header says, a WebP and a GIF, a photograph turned as its camera said, its profile carried and its clear parts kept;
  and the service with a thread of the tests' (`src/testing/fixtures/preview-thread`) that hangs, ends, lies and says its environment: the time, the queue and one asker's share of it, what is kept and what failed remembered.
  `src/picture-previews.int.test.ts` asks for previews over the API, an asker the file is closed to doing no work, and `src/http/plugin-board.int.test.ts` reads one through the plugins' host.
- This list is where to start and not every file: a test sits next to what it covers, and its first `describe` says what that is.
- `src/http/plugin-frame.browser.test.ts` drives a real Chromium (Playwright) against the console listening on this machine, signed in through the fixture's round trip in the browser: the example plugin's page and widget work through the bridge alone, every request made on their behalf under the plugin's own routes;
  inside the frame the origin is opaque, the cookie, the storage and the console's page are out of reach, no request leaves it, and a call the bridge does not know is dropped unanswered; the frame opened as a page of its own is not found;
  and the example plugin's page and widget behind `console serve`, the package's command run as a person runs it, with a token: the frames' files read from the command as anyone, the rest carried with the token, and nothing refused but what the console itself refuses a token.
  `pnpm test:browser`, apart from `pnpm check` and `vitest run`; CI runs it as a job of its own.
  Beside it, `src/http/home.browser.test.ts` drives the front page as a person arranges it, `src/http/plugin-notices.browser.test.ts` the plugins' notices over it,
  `src/http/setup.browser.test.ts` the guide an invitation leads a machine to, `src/http/shell.browser.test.ts` the header over the pages,
  `src/http/agents.browser.test.ts` how an agent account stands as its work begins and ends (ADR-0332), and `src/http/pages.browser.test.ts` what a page does once the console answered, with the answer to one request put in its place by the browser:
  a read that failed said where what was read would stand, and a secret's form, of one value or of a key and its value, that keeps what was typed where the console refused it;
  `src/tenancy/front-pages.browser.test.ts` the front door's own pages over several workspaces, each an origin of its own under `localhost`: two tabs signing in to two of them at once, an address no workspace answers at, and an invitation from the operator who makes it to the workspace it makes;
  and `src/http/desk-records.browser.test.ts` a desk's records on its pages, built from the package and served by `console serve --records`: a file that could not be read named, and what it held never said to be none, nor waited for without end.

## Working on the schema

```sh
docker compose -f deploy/compose.dev.yaml up -d                     # PostgreSQL 18 on 127.0.0.1:5433
# edit src/db/schema.ts, then:
pnpm turbo run build --filter=@skillcdn/console                     # the schema imports the package's vocabulary
pnpm --filter @skillcdn/console-app run generate --name <what-changed>
# review the SQL in migrations/, run the tests, commit schema and migration together
```

Migrations follow expand, then contract, a line apart: a migration takes away nothing that a release of its own line or of the line before reads or writes, so that an installation runs the release it ran before on the database as it now is ([what a release keeps](../../docs/specs/stability.md#an-installation)).
From 0.9.0 on `pnpm check` holds each new one to it ([ADR-0344](../../docs/adr/deploy.md)): within a line of versions a migration only adds, and a statement that changes rows says above itself why the release before runs on them, `-- backfill: <reason>`.
The upgrade test compares every value before and after, so what such a statement changes is named in its list as well ([deploy/releasing.md](../../deploy/releasing.md#testing-a-move-between-releases)).
What takes something away, or binds what a release before writes, waits for the first release of the next line, and names the release that stopped needing it: `-- contract: since <release>, <reason>`.
Whatever the check does not know to be harmless to the release before says why it is, `-- harmless: <reason>`, with any release; what it knows and what it refuses is said at the head of `scripts/check-migrations.mjs`.
An index on a table the board writes all the time (`events` above all, and `runs`) is never built in a migration, whose transaction would hold every write for the length of the build:
it is listed in `src/db/indexes.ts` (`BUILT_INDEXES`), which `migrate` builds concurrently after the migrations, and is left out of `src/db/schema.ts`, so that the generator never writes a migration for it ([ADR-0285](../../docs/adr/deploy.md)).
One on the transcript's events, which are partitioned, is listed there under `BUILT_PARTITIONED_INDEXES` and built a month at a time; the words it is made of (`src/db/transcript-marks.ts`) are the words its queries say, so a change of them is another index under another name.
The generator does not know such an index: a migration that changes a column one is on (`events.task_id` and `events.id`; `runs.project_id`, `started_at`, `id` and `person_id`; of `transcript.events`, `month`, `session_id`, `n`, `kind`, `text` and `data`) takes the index into account by hand.
Integration tests (`*.int.test.ts`) create a database per test file and drop it afterwards.
It is copied from a template, which the first file to need it makes with the real migrations, once for each set of them (`src/db/testing.ts`); a test of the migrations themselves asks for one that is `empty`.
They connect to `postgres-tests` of the compose file, a server held in memory on 5434, unless `TEST_DATABASE_URL` points elsewhere, and they fail, not skip, when no server answers.
Any PostgreSQL 18 whose user may make databases and roles serves; on one with a disk the drop of each database waits for it.

The control database of a deployment that holds several workspaces ([ADR-0363](../../docs/adr/workspaces.md)) has a schema and a set of migrations of its own: `src/db/control/schema.ts`, generated into `drizzle-control/` with its own journal.

```sh
# edit src/db/control/schema.ts, then:
pnpm --filter @skillcdn/console-app run generate:control --name <what-changed>
pnpm exec biome format --write apps/console/drizzle-control         # the generator ends its JSON without a line break
```

The generator knows no trigger: the one that keeps the operator's record written once is written by hand at the end of the migration that makes the table, and a migration that makes the table again carries it again.
The two sets never meet: each has its own table of what was applied and its own lock, and `migrate` applies the control database's where the deployment names one.
A test file of a deployment that holds several workspaces starts from `deploymentOf` or `workspacesOf` (`src/testing/workspaces.ts`): a control database of the file's own under a role that is no superuser, the workspaces made as the operator's word makes them, and every role and database taken away at the end.
Making a workspace runs every migration of the board, some seconds each: a file makes as few as it needs.
`serveWorkspaces` (`src/testing/workspaces-api.ts`) runs the `api` role over such a deployment in the test's process and asks it by host, and `tokenIn` (`src/testing/workspace-people.ts`) lets a member into one workspace as a sign-in does and answers their token.

## Data model

Primary keys are `uuid DEFAULT uuidv7()` and timestamps are `timestamptz`, with one exception noted below.
Every row that belongs to a board carries `workspace_id` and `project_id`, and every query on those tables takes the project ([ADR-0008](../../docs/adr/workspace.md)).

| Table | What a row is | Keys and indexes |
|---|---|---|
| `workspaces` | An organization. A deployment holds one, found by its `key` (`default`), made at boot by whichever role comes first and renamed from configuration since (`ensureWorkspace`). | unique `key` |
| `projects` | The unit of work and of permission. | unique `(workspace_id, key)` |
| `project_members` | A person listed in a project with a `role` in it: `owner` configures it, `member` works on it (checked). A workspace administrator is an owner of every project without a row; a project open to the workspace has everyone of it as a member without one, and a row there lists an owner ([ADR-0035](../../docs/adr/workspace.md)). Who is in a project is the one condition of `src/auth/policy.ts`. | primary key `(project_id, person_id)`; `person_id` |
| `pack_connects` | A project's pack asking to be connected at the deployment ([ADR-0036](../../docs/adr/pack.md)): the `address` asked, the `code` and the `url` the person was shown, the deployment's `secret` to claim the token with, sealed with the console's secret, `interval_seconds`, who asked (`started_by_id`) and `expires_at`. | primary key `project_id`; `expires_at` |
| `workspace_pack_connects` | The same for the workspace's SkillCDN token: one request for the organization's pack at a time, begun by an administrator; the token goes to `workspaces.pack_token`. | primary key `workspace_id`; `expires_at` |
| `pack_notes` | A note on the pack ([ADR-0178](../../docs/adr/skills.md)): what a run showed a skill or a page to lack or to say wrong, or a job no skill fit. | `(workspace_id, state, created_at)`; `(author_id, state)` |
| `people` | A member: a person who signed in through an identity provider and was let in, or an agent account an administrator made ([ADR-0084](../../docs/adr/agent-accounts.md)). | unique `(workspace_id, host, host_account_id)`; unique `(workspace_id, host, lower(login))` where no account is bound; unique `(workspace_id, handle)` where set; unique `(workspace_id, email)` where set; unique `(workspace_id, erased_handle)` where set; `(erase_at)` where set |
| `erasures` | An erasure that is under way ([ADR-0352](../../docs/adr/workspace.md)), a row per member while it is: how far each part of it is, and until the feed and the messages are read the names it reads by. Read by the erasure alone; removed when nothing is left to do. | primary key `person_id` |
| `member_directories` | How a directory of who is in is read ([ADR-0242](../../docs/adr/workspace.md), [ADR-0243](../../docs/adr/workspace.md)), one per workspace and `host` (`gh`, the organization; `google`, the Workspace's directory; checked). | primary key `(workspace_id, host)` |
| `teams` | A team of the workspace ([ADR-0073](../../docs/adr/workspace.md)): its `key`, what it is called by, a project key's shape that never changes and that no project of the workspace has, checked under the workspace's row ([ADR-0074](../../docs/adr/workspace.md)); a `name`, one per workspace without regard to case; `created_at` and `created_by`. | `(workspace_id, key)` unique; `(workspace_id, lower(name))` unique |
| `team_members` | Who is in a team: `team_id` and `person_id`, with `added_at` and `added_by`; rows go with their team or their person. | primary key `(team_id, person_id)`; `person_id` |
| `listings` | A login an administrator let in ([ADR-0022](../../docs/adr/workspace.md)). | unique `(workspace_id, host, lower(login))`; `person_id` |
| `agent_secrets` | A secret of an agent account's store ([ADR-0087](../../docs/adr/agent-secrets.md)). | primary key `(person_id, name)` |
| `agent_secret_approvals` | A sign-in a supervisor approved for an agent account ([ADR-0331](../../docs/adr/agent-browser.md)) | `(person_id, name, host, within)` unique |
| `agent_secret_offers` | A secret a member offered an agent account ([ADR-0169](../../docs/adr/agent-secrets.md)) | `(person_id, created_at)` |
| `agent_secret_accesses` | The account's record of its store: `person_id`, the secret's `name`, the `action` (`set`, `read`, `removed`, `approved`, `revoked`, `said`; checked), who did it (`actor_id`) and the `agent` they did it through when with a token, `seeded`, whether it was a supervisor's doing, `host` and `within` of a sign-in, and where and to whom one was `said` (`place`, `to_id`). Never a value. Read by the account's supervisors; not an event of the feed. | `(person_id, id)` |
| `agent_runners` | What the console knows of an agent account's runner ([ADR-0085](../../docs/adr/agent-sessions.md)), a row per account, made by its first heartbeat or its first signal. | primary key `person_id`; `heard_at` |
| `agent_wakes` | The wakes an agent account keeps for itself for later ([ADR-0145](../../docs/adr/agent-sessions.md)): its `key`, its moment (`at`), its words and the agent it was kept through. The row goes with the signal the worker raises. One that comes again ([ADR-0397](../../docs/adr/runner.md), `every`, `zone`) stays, with its last signal (`raised`), where a turn took it (`taken_session`, `taken_n`) and what came since (`passed`). | primary key `(person_id, key)`; `at` |
| `agent_signals` | The account's record of what it was sent. | primary key `(person_id, number)` |
| `agent_reports` | What a session of an agent account's product reported of a turn ([ADR-0383](../../docs/adr/agent-sessions.md)), until the account's runner read it. | primary key `(person_id, key)`; `(person_id, created_at)` |
| `agent_listens` | Where an agent account listens at a messenger by its own word ([ADR-0190](../../docs/adr/messenger.md)). | primary key (`person_id`, `source`, `place`) |
| `agent_settings` | How an agent account runs, as the console keeps it ([ADR-0385](../../docs/adr/agent-settings.md)). | primary key `person_id` |
| `agent_moves` | The last move between a machine and its product's cloud that was asked of an agent account ([ADR-0412](../../docs/adr/agent-accounts.md)). | primary key `person_id`; index on `asked_by_id` |
| `agent_hosted` | An agent account the console runs itself, or that waits to be run ([ADR-0380](../../docs/adr/runner-service.md)). | primary key `person_id` |
| `agent_product_sign_ins` | The sign-in of its product an account at the console works with, sealed ([ADR-0386](../../docs/adr/runner-service.md)). | primary key `(person_id, driver)`; index on `linked_by_id` |
| `agent_product_links` | A sign-in at a product's page that a person began for an account and that is not linked yet ([ADR-0387](../../docs/adr/runner-service.md)). | primary key `person_id`; unique `id`; index on `started_by_id` |
| `runner_role` | That the role which runs accounts at the console is there, for the workspace, and until when its word holds. | primary key `workspace_id` |
| `agent_writers` | How an agent account takes a writer at a messenger by its own word ([ADR-0355](../../docs/adr/messenger.md)). | primary key (`person_id`, `source`, `writer`) |
| `agent_accounts` | An account an agent account holds elsewhere ([ADR-0089](../../docs/adr/agent-accounts.md)): the account (`person_id`; rows go with it), the `service` by its short name, what the agent is called there (`name`), and who recorded it (`set_by_id`), through which `agent`, when (`set_at`). No secret; read by whoever sees the account, so that taking it out knows what to close. | `(person_id, service)` |
| `agent_wake_cursors` | Where the board's wake rules have read the feed to ([ADR-0157](../../docs/adr/decisions-and-notifications.md)): the number of the last event whose wakes were sent (`after`), a row for the workspace, which one pass of the worker locks against another. The migration that brought it set a workspace that had a history to the feed's end. | `workspace_id` |
| `notifications` | What a member is told of ([ADR-0157](../../docs/adr/decisions-and-notifications.md)): one event of the feed (`event_id`) for one member (`person_id`), once, under the `kind` that says why, made by the worker's pass over the feed. | unique `(person_id, event_id)`; `(person_id, created_at)`; `person_id` where unread; `event_id`; `created_at` |
| `agent_invitations` | The invitation that leads a machine to an agent account ([ADR-0088](../../docs/adr/agent-accounts.md)), a row per account that has one (`person_id`; it goes with the account): the hash of its code (`code_hash`, unique; never the code), who made it (`created_by_id`) and the `agent` they made it through, `created_at` and `expires_at`. Made again in place of the one before; removed when it is taken away, and when the account's command signs in. | `person_id` |
| `agent_signal_files` | A file a supervisor sent with a tell or an interrupt, of any kind ([ADR-0095](../../docs/adr/agent-sessions.md)): the signal it is of (`person_id`, `number`; rows go with it), its `name`, `size`, `content_type`, read off its bytes when it was sent, and the `sha256` its bytes are kept under among the board's files. | `(person_id, number)` |
| `transcript.sessions` | A session of an agent account's runner ([ADR-0086](../../docs/adr/transcript-and-usage.md)), in the transcript's own schema, whose rows name what they are about by id and reference nothing, so that a month of it is moved alone. | `(person_id, started_at)`; unique `person_id` where open, one open session per account |
| `transcript.events` | One event of a session, partitioned by `month`. | primary key `(month, session_id, n)`; `text_sha256` where set; the events by which turns and conversations are told, by what each says (`events_marks_idx`), built by `migrate` a month at a time ([ADR-0285](../../docs/adr/deploy.md)) |
| `transcript.files` | A picture a session handed in, partitioned by `month`: its `id`, the `session_id` and the account, `name`, `size`, `content_type` and the `sha256` its bytes are kept under on the month's shelf. An event names its own session's alone. | primary key `(month, id)`; `(month, session_id, created_at)` |
| `transcript.blobs` | The bytes of a month of the transcript where the store is the database's, partitioned by `month`: the long texts and the pictures under their `sha256`, apart from `blobs`, the board's files. With a bucket they are under the prefix `transcript/<month>/` instead. | primary key `(month, sha256)` |
| `sessions` | Where a member is signed in: a browser, or the command signed in as the account itself ([ADR-0084](../../docs/adr/agent-accounts.md)), by `kind` (`browser`, `command`; checked), neither ever read as the other, and for a command's its `name`, what it called itself when it signed in. | unique `token_hash`; `person_id`; `expires_at` |
| `tokens` | A token a person made for an agent, a script or a console of their own: `name` (what they call it), the SHA-256 of the secret (`token_hash`), never the secret; `expires_at`, which does not move, or is null for a token that does not expire; `last_used_at`, noted at most hourly; `replaced_at`, when they last made another of that name. Removing a token is deleting its row. Rows go with their person (`on delete cascade`). | unique `token_hash`; `person_id`; `expires_at` |
| `connect_requests` | An agent asking to connect ([ADR-0011](../../docs/adr/sign-in.md)). | unique `(workspace_id, code)`; unique `secret_hash`; `expires_at` |
| `sign_in_tickets` | A ticket the front door issued for this workspace and nobody read yet, where the deployment holds several ([ADR-0362](../../docs/adr/workspaces.md)): a digest of it (`id`) and its end, nothing of who signs in. The row is what the ticket is good by: the first reading deletes it, and with no row nobody is signed in. One nobody read goes once past its end, when a later one is issued or read. Empty on a single console. | primary key `id`; `expires_at` |
| `categories` | A kind of work tasks are sorted into ([ADR-0019](../../docs/adr/board.md)), the workspace's own: `key` (what the command and the filters say; immutable), `name`, `color` (one of the package's names; checked). Seeded with the usual kinds when the workspace is made, and by the migration that brought them for the workspaces that existed. Removed only when no task is sorted into it. | unique `(workspace_id, key)` |
| `goals` | A goal of a project's roadmap: `title`, `body` in Markdown, `state` (`planned`, `active`, `done`, `dropped`; checked), `starts_on` and `due_on`, the category it is sorted into or none (`category_id`), who set it (`created_by_id`) and the `agent` they set it through, or null ([ADR-0056](../../docs/adr/board.md)). Its progress is read from the tasks that name it, never kept. | `(project_id, state)` |
| `tasks` | A unit of work in a project. | unique `(project_id, number)`; `(project_id, state)`; `(project_id, due_on)`; `(project_id, archived_at)`; `parent_id`; `goal_id`; `category_id` |
| `task_workers` | The people at work on a task ([ADR-0037](../../docs/adr/board.md)): the `task`, the `person`, and `added_at`, when they came to it, which orders them; each once. A person who may work in the project when put on it; a run taking the task puts its person here. Rows go with their task. | primary key `(task_id, person_id)`; `person_id` |
| `messenger_accounts` | Which account at a messenger is a member's ([ADR-0164](../../docs/adr/messenger.md)), as a plugin that holds `people:accounts` said it: the `messenger` by its name, the `team`, the workspace there, and the `account`, by the messenger's ids, the `person`, and the `plugin` that said it. One member for an account, and one account of a member in a workspace there. |
| `task_follows` | What a member made of one task for themselves ([ADR-0157](../../docs/adr/decisions-and-notifications.md)): the `task`, the `person` and the `state`: `following`, its notifications turned on where their settings would tell them nothing of it, so that they are told of everything that happens on it, or `muted`, turned off where their settings would tell them, so that they are told of nothing of it but a comment that names them |
| `runs` | One agent at work on one task for one person, in the task's project. | `task_id`; `(project_id, status)` |
| `reports` | What a run reported: `body` in Markdown. Rows go with their run. | `run_id` |
| `artifacts` | What a run handed in, with a `label`: a link (`kind` `link`, an https `url`), or a file (`kind` `file`: its `file_name`, `file_size`, `content_type`, and the `sha256` its bytes are kept under in the blob store); a check constraint keeps each kind to its columns. Rows go with their run. | `run_id` |
| `comments` | A word in the discussion on a task ([ADR-0024](../../docs/adr/documents-and-files.md)): the `task`, in its project and workspace, the `author` (a person), the `agent` they wrote through (or null), `body` in Markdown, and `mentions` ([ADR-0338](../../docs/adr/decisions-and-notifications.md)), the `id` of each member it named when written, the words that did (`as`) and where they stand (`at`). Never rewritten or deleted. Rows go with their task. | `(task_id, created_at)` |
| `comment_files` | A file put in a comment, kept as a run hands one in: `file_name`, `file_size`, `content_type`, and the `sha256` its bytes are kept under in the blob store. Rows go with their comment. | `comment_id` |
| `blobs` | The bytes of files handed in, put in comments or on decisions, or attached to pages, under their `sha256`, with their `size`: the PostgreSQL implementation of the blob-store port, which the artifacts, the comment files, the decision files and the document files refer to by hash and nothing else. | primary key `sha256` |
| `decisions` | A question that needs a person, in a project. | `(project_id, answered_at)`; `(decider_id, answered_at)`; `task_id`; `run_id` |
| `decision_files` | A file put on a decision when it was raised ([ADR-0055](../../docs/adr/decisions-and-notifications.md)), kept as a comment's file is: `file_name`, `file_size`, `content_type`, and the `sha256` its bytes are kept under in the blob store. Rows go with their decision. | `decision_id` |
| `documents` | A page of Markdown in a project ([ADR-0009](../../docs/adr/documents-and-files.md)), or of the workspace's own (`project_id` null), which is its rules alone, kept so by a check ([ADR-0023](../../docs/adr/agent-instructions.md)). The row is the latest version; every version is below. | unique `(project_id, path)`; `(project_id, archived_at)`; gin `search` |
| `document_versions` | Every version of a page, from 1: the `title` and the `body` as they were, the `author`, the `agent` or null, when. Rows go with their page. The workspace's own page has one path per workspace (`documents_workspace_path_key`, where `project_id` is null). | unique `(document_id, number)` |
| `document_links` | A link to a page by its path, as a `source` made it in its text: a document, a task or a decision (`source_kind`, checked; `source_id`), to `target_path`. Kept both ways: a page's links are the rows it is the source of, what refers to it the rows it is the target of. | primary key `(project_id, source_kind, source_id, target_path)`; `(project_id, target_path)` |
| `document_files` | A file attached to a page, as a run hands one in: `label`, `file_name`, `file_size`, `content_type`, the `sha256` its bytes are kept under in the blob store, who added it and through which `agent`. Rows go with their page. | `document_id` |
| `plugin_installs` | A plugin an administrator enabled ([ADR-0049](../../docs/adr/plugins.md), [docs/specs/plugins.md](../../docs/specs/plugins.md)) | `(workspace_id, key)` unique; `board_project_id` |
| `plugin_notices` | How a member stands to a notice of a plugin ([ADR-0337](../../docs/adr/decisions-and-notifications.md)), for one `item` of it, which of several things it is about (`''` for none), and one `occasion` of that: `shown_at` and `said`, where it was shown to them by name; `cleared_at`, `closed_at`; `told_event_id` and `told_at`, the event that told them and when | `(workspace_id, plugin_key, notice, person_id, item)`; `person_id` |
| `own_notices` | What one of the console's own notices is of ([ADR-0405](../../docs/adr/what-broke.md)), by its `notice` and its `item`, as the console last saw it: the reason it is broken for (`what`), since when it has seen it so (`broken_at`), since when it does not any more (`gone_at`), and since when it is well (`well_at`) | primary key `(workspace_id, notice, item)` |
| `plugin_grants` | A role of a plugin given by an administrator: `plugin_key`, `role`, and exactly one of `person_id`, `project_id` (the members of the project, following the membership), `grantee_plugin_key` (a plugin that holds the role as itself, ADR-0072), `team_id` (the members of the team, following the membership, ADR-0073) and `everyone` (checked). | `(workspace_id, plugin_key)`; `person_id`; `project_id`; `(workspace_id, grantee_plugin_key)`; `team_id` |
| `plugin_secrets` | A secret setting of a plugin, `sealed` with the deployment's secret under the purpose `plugin-secret`, with `set_at` and `set_by`, `expires_at` where the answer it was sealed from said one, and `source`, `administrator` or the host of that answer (ADR-0070); never returned by a route, never handed to plugin code; the console uses it where the plugin names it. | primary key `(workspace_id, plugin_key, name)` |
| `plugin_keyed_secrets` | The value of a keyed secret setting of a plugin under one `key` ([ADR-0111](../../docs/adr/plugin-outbound.md)), the key the plugin's or read from the answer it was sealed from and no secret: `sealed`, `set_at`, `set_by`, `expires_at` and `source` as `plugin_secrets` has them; at most the setting's `max` keys, counted under a lock per setting. | primary key `(workspace_id, plugin_key, name, key)` |
| `plugin_records` | A plugin's record ([ADR-0051](../../docs/adr/plugins.md)). | `(workspace_id, plugin_key, collection, id)`; `(plugin_key, collection, project_id)`; `(plugin_key, collection, owner_id)`; GIN on `data` and `search` |
| `plugin_record_versions` | A record's data before a write, where the collection keeps history: the hundred newest. Rows go with their record. | primary key `(record_id, version)` |
| `plugin_record_files` | A file on a record: `file_name`, `file_size`, `content_type`, the `sha256` its bytes are kept under in the blob store, who attached it. Counted against `PLUGIN_FILE_BYTES_AT_MOST` with the uploads. Rows go with their record. | `record_id`; `(workspace_id, plugin_key)` |
| `plugin_uploads` | A file uploaded for a plugin's command and not yet attached: the handle (`id`), good until `expires_at` (an hour), for the `person_id` who uploaded it; the janitor removes what expired. | `expires_at`; `(workspace_id, plugin_key)` |
| `plugin_links` | What a plugin's record refers to (`record_id` to a `target_kind` and `target_id`: a task, a decision, a document, a project, a run, or a record of any plugin, with `target_plugin` and `target_collection`), and, with no record, an item of the board the plugin made (ADR-0052), by which a task, a decision and a document answer `plugin`. | `(record_id, target_kind, target_id)` unique; `(workspace_id, plugin_key, target_kind, target_id)`; `(target_kind, target_id)` |
| `plugin_events` | An event a plugin emitted (`ctx.events.emit`): `kind`, `data`, when; numbered in one stream per workspace, which the dispatcher reads from a cursor; 100,000 kept per plugin, for ninety days, the janitor sweeping the rest. Never the board's feed. | `(workspace_id, plugin_key, id)` |
| `plugin_cursors` | Where a plugin's hooks are in the two streams: `console_after` and `plugin_after`, the numbers of the last events delivered, and `attempts` and `next_attempt_at` for the event at the head that failed, retried with backoff. Begun at the settled end of the streams when the plugin is enabled. | `(workspace_id, plugin_key)` primary |
| `plugin_jobs` | A job of a plugin as the scheduler keeps it: `last_run_at`, `last_outcome`, `next_at`, `failed_event_at`, so that a failure is told as an event once an hour, and `failed_since`, its first failure since it last went well, null while it goes well, by which a job that failed twice running is a problem of its plugin ([ADR-0128](../../docs/adr/plugins.md)). | `(workspace_id, plugin_key, name)` primary |
| `plugin_<key>.*` | A plugin's own schema, with `storage:sql` consented to ([ADR-0051](../../docs/adr/plugins.md)). | the plugin's own |
| `feed_order.events`, `feed_order.plugin_events` | The order of the two feeds ([ADR-0125](../../docs/adr/live-pages.md)): each holds no row and never will (`nothing`, a column nothing is written to, and a check that is always false). | none |
| `events` | Everything that happened, in order (`plugin` names the plugin that caused it, ADR-0052, or is null; `via` the plugin the actor acted through where one acted for them, ADR-0072). | `(workspace_id, id)`; `(project_id, id)`; `task_id`; `(task_id, id)`, built by `migrate` beside the running console and not by a migration ([ADR-0285](../../docs/adr/deploy.md)); `run_id`; `decision_id`; `document_id`; `goal_id` |

Some tables need more than their row:

- `workspaces`: `next_task_number` is what tasks were numbered by before projects: unused since, and still there until a migration of its own drops it (expand, then contract).
  `admins_listed_at`: when the logins of `ADMINS`, a setting given up, that nobody had signed in with were listed as administrators, once, or null ([ADR-0244](../../docs/adr/workspace.md)).
  `configured_name`: what `WORKSPACE_NAME` said last, where an administrator gave the workspace a `name` of its own since, or null ([ADR-0035](../../docs/adr/workspace.md)).
  `members_synced_at`: when the organization at the git host was last read whole ([ADR-0022](../../docs/adr/workspace.md)), or null.
  `bounds_near`: which of what the workspace holds stood at four fifths of its bound, or over, when the worker last counted, by name, so that each crossing is told once whichever worker counts ([ADR-0365](../../docs/adr/workspaces.md)).
  `still_until`: until when the time the workspace was not served was taken out of its dates, written with them as it is opened again ([ADR-0407](../../docs/adr/workspace.md)); null for one that never was closed or suspended.
  `people_visibility`: who sees whom on the People page ([ADR-0035](../../docs/adr/workspace.md)), `everyone` or `shared_projects` (checked); `week_start`, the day the calendars begin a week on, `auto`, `monday` or `sunday` (checked); `time_zone`, an IANA name the command prints moments in, or null.
  `handle` and `domain`: the organization's short name and its mail and web domain, or null, and `services`: what its agents work with, each a kind and a few short parameters as JSON read by schema on the way in, no secret among them: `identity`, `git`, and `messengers`, a list ([ADR-0089, ADR-0324](../../docs/adr/agent-accounts.md)).
  A row written before the list holds one `messenger` in its place, which is read as the list of that one and written as a list at the next change of a service; no migration rewrites it.
  Beside the list a row keeps its first as `messenger`, which is all that 0.8.0, the release before the list, reads of them (expand, then contract): written since 0.8.1.
  Where a row holds both and the list's first reads as the one beside it, the list is what is read: the two are compared as they are read, without a parameter the kind does not take, by the one rule an answer's are read by too (`messengersOf` in the package).
  Where they differ, or the row holds a list and no `messenger`, a console of a released version, 0.8.0 gone back to, changed the messenger or took it away since: the row is read as naming that one, or none, so that a messenger taken away there does not come back to every agent account once the image after it is back; a second messenger is named again on the Settings page.
  So the key does not go in one release: a row left disagreeing is written again only at the next change of a service, and a release that read the list alone, whatever stands beside it, would bring back what the older console took away.
  Before any release reads the list alone, a migration of that release writes the rows again as they are read now; a row that holds `messenger` alone goes on being read as the list of that one, and the key is written, and answered, for as long as a console may go back to one that reads it or a reader of this rule is let in.
  A service is read as its kind takes it: a parameter the kind does not take, or one not spelled as its kind spells it, kept while the kind was any word, is left out, and is gone from the row at the next change of a service.
  `language`: the workspace's language ([ADR-0081](../../docs/adr/pages.md)), the tag of one the console speaks, for whoever has none of their own, or null.
  All four kept by an administrator on the Settings page and read on every request that depends on them.
  `pack_token` and `pack_token_set_at`: the SkillCDN token the organization's pack is read with ([ADR-0036](../../docs/adr/pack.md)), sealed with the console's secret, and when it was set, both or neither (checked); what a project reads with when it names no address and holds no token of its own.
  `pack_keeper_id`: the member who keeps the organization's skills ([ADR-0178](../../docs/adr/skills.md)), null for nobody and again when they are removed;
  `pack_round_at`: the hour of the keeper's round, `HH:MM` in the workspace's time zone (checked), `03:00` unless an administrator says another, null for no round; `pack_rounded_at`: when the worker last woke a keeper for a round, which is what a note is new against.
- `projects`: `key` (what paths and the command say; immutable), `name`, `description`, `visibility` (`workspace`: everyone of the workspace is a member; `private`: only those listed; checked), `skills_address` (canonical, or null for the organization's),
  `pack_token` (the token the project reads a private pack with, sealed with the console's secret, [ADR-0028](../../docs/adr/pack.md)) and `pack_token_set_at` (both or neither; checked),
  the project's mark, `color` (one of the package's names, or null; checked), `symbol` (or null) and `glyph` (the name of an icon of the console's pack shown in the symbol's place, or null; held to the pack at the edge and by no check, since the pack grows; [ADR-0142](../../docs/adr/look.md)),
  its own image for it, `icon_sha256` and `icon_content_type` (the hash the blob store keeps the bytes by and the kind they were found to be; both or neither; checked), and `next_task_number`, the number the next task of the project gets.
  `archived_at` is when an administrator archived it, or null while it is in use ([ADR-0193](../../docs/adr/workspace.md)): the row and everything of the project stay, so the key stays taken;
  the listings leave it out (`projectInUse` and `ofProjectInUse` in the policy, which `mayWorkIn` holds to), and nothing is written in it, refused where the board is told of a change (`recordEvent`), whatever route the change came by.
  The migration that brought projects made one, `general`, open to the workspace, and moved the board into it.
- `project_members`: Rows go with their project or their person (`on delete cascade`).
- `pack_connects`: One per project, replaced by a new request; gone when the token is claimed, the request ends or an owner gives it up; the token goes to `projects.pack_token`, never here.
- `pack_notes`: The `pack` it is on, the address as the console read it when the note was left; the `path` of the skill or the page, null for a job no skill fit; the `body`; who left it (`author_id`) and the `agent` they left it through;
  the project it was left from (`project_id`, null where none was named, and again when the project goes); the `state` (`open`, `done`, `dropped`; checked); and, once closed, the `outcome`, who closed it (`closed_by_id`, `closed_agent`) and when (`closed_at`), all or none of them (checked against `state`).
  Not an event of the feed, and it tells nobody: the keeper's round reads what waits.
  Who reads a row is the policy's to say (`packNoteReadableBy`): its author, an administrator, and the keeper where it is on the organization's pack or from a project they may see.
- `people`: `kind`, `person` or `agent` (checked), which never goes back; the provider (`host`: `gh`, `google`) and its immutable `host_account_id`, which is what a member is known by, so that a renamed account stays the same person;
  an agent account added at a git host carries it from the start where the organization said which account its `login` is, so that its first sign-in is that account's alone, and it is null until the first sign-in where the host did not say, or makes its own addresses,
  and that sign-in binds the account to the row where something vouches for the login then ([ADR-0126](../../docs/adr/agent-accounts.md)); `login` (a login at GitHub, an address at Google), `name` and `avatar_url` as the provider said at the last sign-in; `role`, `admin` or `member`, the console's own record;
  `status`, `active` or `deactivated`, with `deactivated_at` (both or neither; checked), and `source`, what let them in at their last sign-in, `organization`, `domain` or `listed` (checked) ([ADR-0022](../../docs/adr/workspace.md));
  `language`, the tag of the language the person reads in, the one they chose or the one the pages first saw them in, or null until then; `manager_id`, whom they report to, another person of the workspace an administrator named, or null;
  `agent_line_closed`, whether they closed the line over a board that says how to connect an agent ([ADR-0348](../../docs/adr/pages.md)), false until then and of whoever was erased (checked, `people_erased_line_check`);
  `email`, their work email, lowercase, Google's at sign-in or an administrator's word, or null until known, read by an administrator, the person and a plugin with `people:read:email` ([ADR-0069](../../docs/adr/workspace.md)); `title`, what the member does in a line, or null;
  `out_of_directory_at`, when a reading of the Workspace's directory deactivated them, null otherwise and cleared by an administrator's word, so that a reading lets back in only whom a reading put out ([ADR-0242](../../docs/adr/workspace.md));
  for an agent account `handle`, what the pages and the command call it by, immutable, and `avatar_seed` with `avatar_parts`, what its avatar was rolled from and the indexes into a set of the package's shapes it is drawn from, its `name` the console's own and its `avatar_url` null; `last_login_at`, null until that first sign-in;
  `came_at`, when an agent account that signs in nowhere itself was first here, by a run at the console or by what an environment made for it asked, so that it counts as an administrator ([ADR-0180](../../docs/adr/agent-accounts.md)); null until then, and kept when that session ends.
  An agent account has a handle and parts and a `manager_id`, in either `role` ([ADR-0180](../../docs/adr/agent-accounts.md); the check `people_agent_standing_check` held it to `member` before), and a person has an account and a sign-in (all checked).
  Never deleted: what they did names them.
  `erase_at`, when an erasure an administrator asked for begins ([ADR-0406](../../docs/adr/workspace.md)), with `erase_by_id` and `erase_agent`, who asked and through which agent: set together, on a row that is out and not erased alone (checked, `people_erase_at_check`), and null again once it was called off, the member is back in, or it began;
  `erase_put_off`, whether it was found late and given a day more, which is done once, and false where none waits (the same check).
  `erased_at`, when an administrator erased them ([ADR-0352](../../docs/adr/workspace.md)): the row is then an anchor for what they wrote, its `login` the console's token `removed member`, out and a `member`, with no account, name, picture, email, title, handle, manager, language or settings (checked, `people_erased_check`), and it is outside the unique logins;
  `erased_handle`, the SHA-256 of an erased agent account's handle, by which the handle stays taken ([ADR-0353](../../docs/adr/workspace.md)), set on an erased row alone (checked);
  `erased_months_away`, the months of an erased account's transcript whose tables were not in the database when its sessions were removed;
  `erased_feed_left`, whether words of the console's, in the feed or in what it told an agent account, that say a name they carried were left as written because another member carries it;
  and `erased_lines_left`, which of the lines the workspace says to whoever is not in named them then, a line taken out as it is changed: each what the erasure answers at every asking, and set on an erased row alone (checked, `people_erased_left_check`).
- `erasures`: `person_id` and `workspace_id`, which the row goes with; `step`, which of `feed`, `signals`, `labels`, `settling`, `lines_since`, `labels_again` and `records` is next (checked); `line`, the number of the member's `person.erased`, `feed_at`, where the feed was read to, and `reached`, where any other step is;
  `login` and `handle`, what the member was called, kept for the steps `feed` and `signals` and null after them (checked, `erasures_names_check`), with `login_shared` and `handle_shared`, whether another member carried the name then, and `left_at`, when they were taken out;
  `called`, everything they went by, their name and address among it, each with whether another member goes by it too, for the arguments of a plugin's command, kept for the step `feed` alone (checked, `erasures_called_check`);
  `files`, the hashes of the files that were sent to an agent account, each until its bytes have gone from the store, and null once none is left;
  `settles_at`, an hour after the erasure, when the lines written since are read; and `tried_at`, when a pass last took it up, so that the next begins with another.
- `member_directories`: `token`, the refresh token of the grant an administrator connected, sealed (`directory-grant`) and resealed by `migrate reseal`, or null; `account`, the Google account that granted it; `domain`; `connected_by_id` and `connected_at`;
  `read_at` and `members`, the last reading that went through; `failing_since` and `failure`, the streak of failed readings and why; `told_at`, when the administrators were last told, so that a streak, or a directory not connected, is told once.
- `listings`: the `host` (checked) and the `login` as spelled, compared without regard to case; `person_id`, the person who signed in with it, once someone has, from when on the row is theirs under whatever login they carry, or the agent account it was made with, whose row is written before anyone signs in;
  `listed_by_id`, the administrator, or null for one the console made on a reactivation or the operator granted; `role`, `admin` where the operator granted the login an administrator's role before anyone signed in with it ([ADR-0244](../../docs/adr/workspace.md)), or null (checked):
  the sign-in that uses it makes the person an administrator, and the role leaves the listing then, the listing itself where the organization or the domain let them in.
  A listed person's row goes with their deactivation, and with them (`on delete cascade`).
- `agent_secrets`: the account (`person_id`), the `name`, the value `sealed` with the console's key for that account and that name, so that a row moved to another opens for nobody; `expires_on`, the day the value ends on where one is known; `seeded`, whether a supervisor set it; `set_by_id` and `set_at`;
  `warned_on`, the day the account was told that the value's day is near, null until then and again when the value is set anew;
  `host`, the host the secret belongs to ([ADR-0208](../../docs/adr/agent-browser.md)), as a browser says a page's, null until the account's browser first used it at a page or the account said one, and kept through a value set anew.
  Rows go with their account (`on delete cascade`).
- `agent_secret_approvals`: the account and the secret's `name`, which it goes with (`on delete cascade` of the secret's row); `host`, the sign-in's, and `within`, the page's that shows it, each as a browser says a page's; who approved it (`approved_by_id`) and the `agent` they did it through.
  One taken back is deleted; the account's record keeps both.
- `agent_secret_offers`: the account (`person_id`), the `name` proposed, the value `sealed` for that account and that offer while it waits and null from then on (checked against `state`), the `note` of what it is for, `expires_on`, who offered it (`offered_by_id`) and the `agent` they did it through, the `state` (`waiting`, `taken`, `left`, `lapsed`;
  checked), the name it was taken under (`taken_as`), until when it waits (`ends_at`) and when it ended (`decided_at`).
  Dated by the console's clock.
  Never part of the store; read by the account, by its supervisors, and by a member for their own offers.
- `agent_runners`: how the agent stands (`state`, checked; `reason`; `state_at`, since when the state stands; `reason_at`, when the reason was said, another moment than `state_at` where the reason changed under a state that stayed, and null for a row of before, whose reason no moment is known of;
  `state_until`, until when where its runner said, as when a usage limit resets, [ADR-0150](../../docs/adr/transcript-and-usage.md)), when the runner was last heard from (`heard_at`), the last signal it delivered (`delivered`), the number the next signal takes (`next_signal`), the `stop` that stands (`stop_signal`,
  cleared by a `restart` or a `reset`), the open session (`session_id`), what its product last said of its allowance (`usage`, JSON read by schema on the way in, a window each until its reset, [ADR-0156](../../docs/adr/transcript-and-usage.md)), when its product's sign-in ends and by whose word, as its runner last said
  (`sign_in`, JSON read by schema on the way in, [ADR-0261](../../docs/adr/runner.md); `sign_in_told` is written and read by releases before 0.9 alone), what the runner said of itself, as JSON read by schema on the way in (`machine`,
  with what the runner says keeps it and whether that ends with a login where it says, [ADR-0292](../../docs/adr/runner-service.md), `runner`, `product`, `offers`, `running`, `sources`, how each of its wake sources stands,
  [ADR-0144](../../docs/adr/runner.md), and `jobs`, the jobs it runs by itself with when each last ran, how it ended and since when it fails, null where it says none, [ADR-0295](../../docs/adr/runner.md)),
  and the `model` and the `effort` chosen for it, null each for the product's own;
  the hours the account keeps ([ADR-0085](../../docs/adr/agent-sessions.md)), `day_start` and `day_end`, `HH:MM` in the workspace's time zone, null for the usual start and for no end, and the days its last briefing and its last wrap were sent on (`briefed_on`, `wrapped_on`), by which each is sent once a day;
  `load`, what the runner last measured of its machine, as JSON read by schema on the way in ([ADR-0293](../../docs/adr/runner-service.md)):
  its OS account's share and the machine's room, kept while the runner is on the same machine and null once it says another; and `listens`, how many times the account said anew where it listens at a messenger (`agent_listens`), which the heartbeat answers so that the runner reads the places only when they changed.
  Rows go with their account (`on delete cascade`).
- `agent_signals`: `person_id` and `number`, counted per account from 1; the `kind` and the `source` (checked); who sent it (`by_id`, null for the console itself) with the `agent` and the `plugin` they acted through; a reference (`key`); the words (`text`); for a `set` the whole choice as JSON;
  and whether it `waits` ([ADR-0214](../../docs/adr/decisions-and-notifications.md)), said by whoever raised it of a `wake` or a `tell` and false of every other: it begins no turn, and its runner hands it over with what wakes the account next.
  Whom the console's own words in it call by name is kept beside them (`names`, a list of each member's id and what they are called there; null in a row of before 0.9): the erasure finds them by it ([ADR-0352](../../docs/adr/workspace.md)), and no route answers it.
  Append-only but for that erasure, and not an event of the feed: writing one notifies the `console_agents` channel with the account's id, which wakes that account's stream alone.
- `agent_reports`: the account (`person_id`; rows go with it), the report's name (`key`), its words as JSON with the account's secrets out of them (`text`), when the account's runner was sent it (`sent_at`, null until then) and when it came (`created_at`).
  Written by the account's own command alone; a report of a name that is there changes nothing, and the latest 200 of an account are kept.
  Once the runner was sent one its `text` is emptied and its name stays; writing one notifies the `console_agents` channel as a signal does.
- `agent_settings`: the account (`person_id`; the row goes with it), its `settings` as one JSON document, read by the package's schema whenever it is read and 32 KB at the most, a key left out being its default, so that an account nobody said a setting of has no row;
  `revision`, how many times they were said anew, which the heartbeat answers so that the runner asks for them only when they changed; `moved_at`, when a desk's `runner.json` was taken into them, after which no desk's file is; and `updated_at`.
- `agent_moves`: the account (`person_id`) and whoever asked for the move, and when (`asked_by_id`, `asked_at`; the row goes with the account, and with whoever asked but where it `owes` a first word), where to and with which driver (`to`, checked; `driver`);
  `brought`, `stays` and `needs`, lists of lines in the account's own words, none with a secret in it ([ADR-0398](../../docs/adr/agent-secrets.md)), and `said_at`, when it said them, null until it did;
  `moved_at`, when its settings said the other place, written in the transaction that changed them.
  From then until its runner there begins to take its signals, `owes` holds what its first word there says beside the first two lists; written then, `told` is the number of its signal: one of the two at the most, checked.
  Asked anew the row is written over, but for these two, and for what it brought and what stays until that word is read; called off, it goes, or, where it has any of that, stays with `to` null until the next asking.
- `agent_hosted`: the account (`person_id`; the row goes with it), the process of the `runner` role that has it (`held_by`, a number the process gives itself, without which nothing of the account is written or opened by it);
  `state`, what its runner keeps between two runs, and `kept`, by the wake source's name, the ids and moments that source keeps, never a word of a message;
  `waits`, why it does not run, in one word, `resting_at`, since when it was let go of with nothing to do, `queued_at`, since when a message of it waits for its call to begin, once that is longer than a moment, and `updated_at`;
  `left_at`, when the runner of a machine left what stands here and let the account go, and `behind`, where one was away as the console's own began: which machine, the last signal it was known to have, and what it left of its own since, until it is taken ([ADR-0392](../../docs/adr/runner-service.md)).
- `agent_product_sign_ins`: the account (`person_id`) and the product (`driver`; checked), `sealed`, the files of the sign-in with both of those in them, under the purpose `product-sign-in`, and `version`, another number at every writing;
  `form` (`page`, `file`; checked), who linked it and when (`linked_by_id`, `linked_at`; the row goes with either), `ends_at`, when the product says that it ends, `told_days`, written and read by no release since 0.9, and `out_at`, since when nobody is signed in with it.
- `agent_product_links`: the account (`person_id`), `id`, another at every beginning, the product (`driver`; checked), who began it, when and until when it is good (`started_by_id`, `started_at`, `ends_at`), and `state` (`asked`, `shown`, `sent`, `failed`; checked);
  `held_by`, the process that runs the product's command for it, the `link` and the `code` whoever began it is shown, `takes_code`, `answer`, the code the page gave them, sealed until the command has it, and `problem`, why it came to nothing, in one word: one that failed holds no link and no code (checked).
- `runner_role`: the workspace (`workspace_id`), the process (`instance`), its `version`, since when it is there without a gap (`since`), when it last said so (`heard_at`) and until when that holds (`until`).
- `agent_listens`: the account (`person_id`; rows go with it), the wake `source` by its name, the `place` as that source's keys spell it, `<conversation>` or `<conversation>:<thread>`, which the console keeps as a name;
  whether the word lets a thread go or leaves a conversation out of what is gathered for the account (`off`, [ADR-0216](../../docs/adr/messenger.md);
  without it a thread or a conversation is one followed ([ADR-0323](../../docs/adr/messenger.md)), which is what a conversation put back is kept as, and the rows of before 0.6.6 of a conversation then heard whole were taken away by the migration `0078_agent_listens_heard_whole`), through which `agent` it was said, and when (`set_at`).
  Said by the account alone; read by it, by its runner and by its supervisors.
- `agent_writers`: the account (`person_id`; rows go with it), the wake `source` by its name, the `writer` by the account the messenger gives them, which the console keeps as a name, `how` the account takes what they say to it (checked: `now`, `gathered`, `off`; a word taken back is no row), through which `agent` it was said, and when (`set_at`).
  A word of a writer whose account at the messenger was a member's goes when that member is erased (ADR-0352).
  Said by the account alone, with where it listens and counted with it (`agent_runners.listens`); read by it, by its runner and by its supervisors.
  An administrator removes what is kept of a writer outside the workspace (`POST /api/v1/outsiders/erase`); `agent_runners.outside_removed` then keeps, for two days, a digest that stands for them and until when, so that the day's counts a runner says are kept without their id.
  Fifty conversations left out, a hundred threads and a hundred conversations followed an account, the oldest thread or conversation followed let go of for one more.
- `agent_wake_cursors`: How many passes in a row failed at one event is counted by the process that makes them and kept in no column: after twelve the event is passed over, with an error in the log.
- `notifications`: `followed` where they are told because they turned the task's notifications on themselves, `woken` where the console told the member itself by a wake of its agent account, which is made in the transaction that sends the signal.
  The thing it is of (`project_id`, `task_id`, `decision_id`, or `about_id`, the agent account whose standing it is) is what a read checks that the member may still see.
  `read_at` once they read it, one moment for all that a request marks, by which the pages tell what was new when a list was opened.
  Dated by the event; let go after ninety days by the janitor.
  What a member chose to be told of is `people.notifications`: the kinds they turned on or off, the projects turned off and whether their own agents count, and null while they chose nothing; what a plugin that carries notifications elsewhere sends of them is that plugin's to keep, in its own records or tables.
- `transcript.sessions`: the account (`person_id`) and its `workspace_id`; the `month` it began in (`2026-11`; checked), under which everything of it is kept; `started_at`, `ended_at` and how it `ended` (checked; null each while open); what it ran (`product`, `model`, `effort`, `resumed`, `machine`);
  the number of its last event (`events`) and when that came (`last_event_at`, moved on in a session that is open as a workspace that stood still is served again, [ADR-0407](../../docs/adr/workspace.md));
  what its agent is at (`work`: the turn under way, the sub-agents at work and when the last of either ended, folded as its events arrive, [ADR-0332](../../docs/adr/transcript-and-usage.md); null for a session of before);
  and `chain`, the head of the chain its events' digests fold to ([ADR-0090](../../docs/adr/transcript-and-usage.md)), null for a session begun before the chain was kept;
  and `sealed`, the numbers of its events that were sealed, in the order they were ([ADR-0103](../../docs/adr/transcript-and-usage.md)), which a month that was put away is held to.
  The row stays whatever becomes of its month.
- `transcript.events`: `session_id` and `n`, numbered per session by the runner; the account (`person_id`); the `kind`; when it happened (`at`) and when it arrived (`received_at`); the `text`, its beginning where `text_sha256` and `text_size` name the whole on the month's shelf of the blob store;
  the facts (`data`) and the pictures (`files`) as JSON read by schema on the way in; and for a sealed event `sealed_at`, `sealed_by_id` and `sealed_reason` in place of what it held; and `digest`, the hash of what the event held when it arrived, a link of its session's chain, which sealing leaves.
  What is hashed is said once, by `eventDigest` in `src/transcript-chain.ts`: what the row holds and never when the console received it, a long text by the beginning the row keeps with the hash and the size of the whole,
  a picture by the hash of the bytes kept ([ADR-0278](../../docs/adr/documents-and-files.md)), under a form that is numbered and in every digest (`CHAIN_FORM`).
  Append-only but for sealing.
  A month's partition is `transcript.events_2026_11`, made when a session begins in the month, and by the worker ahead of time, with those of `files` and `blobs` (`ensureMonths`):
  each as a table of its own, `like` its parent `including all`, then attached to it, which takes `SHARE UPDATE EXCLUSIVE` on the parent and so waits on no read, no write and no role that holds the parent through a function of the catalog, as `create table ... partition of`, which takes `ACCESS EXCLUSIVE`, would.
  The new table is empty, so the attach checks no row; it needs no `CHECK`.
  One transaction under an advisory lock, so that two processes make a month once; a table of the month's name that is there is left as it is, attached or detached.
  The worker detaches a month's partitions once every session of it is past (`putAwayMonths`, ADR-0230): `detach partition ... concurrently`, the events first, one left pending by a pass cut short finished first; the tables stay.
  What a reader is answered of a session is held to the age of each event by `received_at`, the console's clock (`eventsReceivedBefore`).
- `sessions`: the SHA-256 of the cookie's token or of the secret the command presents (`token_hash`), never the token, and null once the session ended; `expires_at`, which moves while the session is used, and is the moment of its end for one that ended, so that it is past its time to every read; `last_seen_at`;
  `user_agent`, what the browser called itself when the session began, cut to a line, and `hint_brands`, `hint_mobile` and `hint_platform`, the three hints it sent unasked beside it, cut as SkillCDN's `browserSaidOf` cuts them, null each for a browser that sent none,
  for a command's and for a session begun before they were kept ([ADR-0290](../../docs/adr/sign-in.md));
  `address`, where it last came from as the server saw it, noted with `last_seen_at`, and its place as a trusted proxy named it, `country`, `region` and `city`, each null when unknown and written with the address, a request whose address is not known leaving all four as they were;
  `signed_in_address`, `signed_in_country`, `signed_in_region` and `signed_in_city`, the same of where it signed in, null for a session begun before they were kept ([ADR-0241](../../docs/adr/sign-in.md));
  `signed_in_with`, the key of the provider its person signed in through (checked), null for a command's and for one begun before it was kept; `ended_at` and `ended_by` (`sign_out`, `ended`, `supervisor`, `expired`; checked), null each while it lives:
  a session that ended is kept for `SESSION_HISTORY_DAYS` as a past sign-in, says how it ended and holds no hash, and one that has not ended holds one (checked) ([ADR-0256](../../docs/adr/sign-in.md));
  `made_for` (`runner`, `environment`; checked), null for one somebody signed in to:
  `runner` is the session of a run at the console ([ADR-0390](../../docs/adr/runner-service.md)), whose end only that run moves, which is in no list of sign-ins and goes with the run, and `environment` one a person made for a place away from every machine,
  which ends on its day, is in the list of those alone and stays two weeks after its end, while whoever made it is told of that ([ADR-0404](../../docs/adr/what-broke.md));
  `made_by_id`, that person, set for such a one and no other (checked): it is good while they supervise the account, and the row goes with either;
  the person reads these of their own sessions, living and past, and ends any that lives (board #309).
  Rows go with their person (`on delete cascade`).
- `connect_requests`: the `code` a person approves, the SHA-256 of the secret the command claims the token with (`secret_hash`), what the agent calls itself (`agent`), `client_address`,
  where the request came from as the trusted proxies resolve it (null when the console could not tell), by whose network the live requests nobody approved are counted, an older one making way at the bound ([ADR-0047](../../docs/adr/sign-in.md));
  `client_country`, `client_region` and `client_city`, its place as a trusted proxy named it, and `user_agent`, what the client called itself, cut to 200 characters, each null when unknown, which the page of the request shows ([ADR-0240](../../docs/adr/sign-in.md));
  and once approved who (`approved_by_id`), the token's `name` and `token_days` (null for one that does not expire) and `approved_at`; `expires_at`, fifteen minutes after it began.
  The row goes when the token is claimed, when it makes way, or with the sweep once expired; the token itself is never here.
- `goals`: `starts_on` and `due_on` are the day the work towards it is meant to begin and the day it is meant to be reached by, each a `date`, read and written as the string it is.
- `tasks`: its `number` in the project, `title`, `body` in Markdown, `state` and `priority` (checked against the package's vocabulary), the `owner` (a person, whoever wrote it unless handed over) and the `agent` the task was written through, or null ([ADR-0056](../../docs/adr/board.md)), the `reviewer`,
  the member who judges it when it is up for review, or null, which leaves the verdict with its owner, the `parent` for a breakdown (a task of the project, never itself or one of its own descendants), the `category` (of the workspace, or none) and the `goal` (of the project, or none), the plan,
  `starts_on` and `due_on` (days), the moments the board keeps itself, `started_at` and `done_at`, `archived_at` once it was put away ([ADR-0029](../../docs/adr/board.md)), and `links`, the `https` URLs with a label that the API checked.
- `messenger_accounts`: Read for an agent account's runner (`writersFor`) only where the plugin is enabled and holds the capability now; every change an event of the workspace (`person.updated` with the field `account`).
- `task_follows`: no row for a task left as their settings have it, or turned back to that.
  Each goes with its task and its person.
- `runs`: the `task`, the `person` the agent acts for, the `token` it presented (while it exists), what the agent calls itself (`agent`), `status` (`running`, `waiting`, `finished`, `failed`, `abandoned`; checked), `summary` in Markdown once it ended, `task_state_before`, the state the take found the task in (one of the task's states, checked;
  a run that took another over keeps what that one found; null for a run from before it was kept), which a run given up puts the task back to ([ADR-0114](../../docs/adr/runs-and-reviews.md)), `started_at`, `ended_at`, and `last_heard_at`, when the agent was last heard from through the run:
  its start, then each report, artifact and question ([ADR-0020](../../docs/adr/runs-and-reviews.md)); and `session_id`, the session of an agent account's runner the run was begun in, named and not referenced ([ADR-0086](../../docs/adr/transcript-and-usage.md)).
- `blobs`: With a bucket configured ([ADR-0016](../../docs/adr/deploy.md)) the bucket is where files go, and this table is read for what was kept before it and never written again.
- `decisions`: the `question`, a `body` in Markdown (the context), the `options` (each with an `id` an answer names and a `label`; a person's own answer, written instead of choosing, is one more, marked `own`), the `task` it is about (or none), the `run` that raised it (or none), who `raised` it, who is to answer (`decider_id`:
  the raiser unless another person of the project was named, [ADR-0042](../../docs/adr/decisions-and-notifications.md)), the answer: the chosen option's id (`answer`), `answer_note` (the rationale), `answered_by_id`, `answered_agent` (the agent the answer came through, or null;
  [ADR-0056](../../docs/adr/board.md)) and `answered_at`, all null while the decision waits;
  `revision`, how often what it asks was changed while it waited ([ADR-0055](../../docs/adr/decisions-and-notifications.md)); `cost`, what an agent account asks to spend or to do that cannot be undone, null on every other decision, and `answer_relayed`, whether that account wrote down an answer it was given elsewhere ([ADR-0374](../../docs/adr/agent-conduct.md));
  and `outcome`, what followed, in Markdown, with `outcome_by_id`, `outcome_agent` and `outcome_at`, who wrote it, through which agent, and when, all null until written ([ADR-0009](../../docs/adr/documents-and-files.md)).
- `documents`: its `path` (segments of lowercase letters, digits and hyphens, separated by slashes; immutable), `title`, `body` and `version` as of the latest version,
  who made it (`created_by_id`) and who wrote the latest version (`updated_by_id`) through which `agent`, `archived_at` (null while current), and `search`, the words of the title and the body as the database keeps them for its own text search.
- `document_links`: The target is a path, not a row, since a link may name a page not written yet; the rows of a source are replaced whenever its text is written.
- `plugin_installs`: `key` (unique in the workspace), `package_name`, the `version` and the `data_version` it was last brought to, `state` (`enabled`, `disabled`, `needs_consent`;
  checked), `consent` (the capabilities consented to, jsonb), `board_project_id`, `projects` (`"all"` or the keys, jsonb), `settings` (jsonb, without the secrets), `notices` (what stands for everyone a notice is for, by its key and then by its items: the occasion, the values, since when and until when, jsonb), when and by whom enabled, when disabled.
  What is installed is read from `PLUGINS_DIR` at boot; a row whose package left the directory is orphaned.
- `plugin_notices`: Whom none of it happened to has no row.
  Under an empty `plugin_key` it is of the console's own notices ([ADR-0404](../../docs/adr/what-broke.md)): `notice` is the key and `item` what it is of, a row goes a day after its thing is over, and one of `joined` a day after it was told.
  What the notices of a plugin are is the manifest's; the rows go with their person and with the plugin's purge, and of the items of a notice that are over for a member, once there are many, all but the last hundred they closed and the last hundred of the others are deleted by the pass that tells.
  `told_event_id` holds an event's number and no reference, since a constraint made on `events` holds whoever writes to the feed meanwhile.
- `own_notices`: One a thing, and none for one that is well or there no more: the pass that tells writes it and takes it away.
  It says for no one that a notice stands; whom it is for and who was told is in `plugin_notices`.
- `plugin_grants`: Rows go with their person, their project or their team.
- `plugin_keyed_secrets`: A table of its own, so that what the release before reads and writes of `plugin_secrets` stands; `ctx.secrets.move` takes a setting's one value of before out of `plugin_secrets` and into it.
  Never returned by a route, never handed to plugin code.
- `plugin_records`: `plugin_key`, `collection`, the `data` (jsonb; checked against the collection's schema in the plugin's thread, 64 KiB at most, 100,000 records a plugin),
  `search_text` (what the collection's search fields held at the write) with its `search` vector, `project_id` where the collection links records to a project, `owner_id` the person the collection's owner field names, `version`, who wrote it and through which agent, `archived_at`.
  `where`, `order` and `aggregate` reach into `data` by the collection's indexed fields (a GIN index on the jsonb), beside `id`, `owner` and `project`.
- `plugin_events`: Inserted by `emitPluginEvent` alone, in a transaction of its own under the lock of the stream's order (`feed_order.plugin_events`), and read by number no further than its settled end ([ADR-0125](../../docs/adr/live-pages.md)).
- `plugin_<key>.*`: made when the plugin is enabled, owned by the login role of the same name, which has `USAGE` and `CREATE` on that schema and may use no schema of the console's nor another plugin's, `PUBLIC` losing what it held on them when the role is provisioned ([ADR-0133](../../docs/adr/plugins.md)),
  a `search_path` of the schema, a statement timeout of ten seconds and four connections, and whose password every process of the deployment arrives at by itself, a keyed hash of the role's name under the password of the console's own address, kept nowhere ([ADR-0148](../../docs/adr/plugins.md)).
  The console's user holds what the role holds, so that it may end the role's sessions and drop what the role owns.
  The plugin's `migrations/*.sql` are applied as the role, those applied kept in the schema's own `_migrations`; `ctx.sql` runs on a pool of the role.
  Purge drops what the role owns, the schema and the role.
  Needs a console user that may make roles (`CREATEROLE`); without it, the capability is unavailable in the deployment and such a plugin cannot be enabled.
- `feed_order.events`, `feed_order.plugin_events`: There to be locked: whatever writes an event of the feed locks its table in `ROW SHARE` mode until its transaction ends, and whoever reads the feed by number asks for it in `EXCLUSIVE` mode without waiting, through the function `feed_order.writers_ended(feed)`, which answers whether no writer is under way and gives the lock up with the statement.
  The function is written by hand in migration 0063, runs with its caller's rights, and is its owner's alone to call.
  The schema `feed_order` is the console's role's, and nobody else may use it, so that nobody else can name the tables to lock them: a role that may use a schema may lock a table in it without any right on the table.
  Never altered while a console runs.
  A writer that is stuck holds a feed's settled end for about half a minute after its last statement: the pool (`createDatabase`) has the server end a transaction of the console's own after thirty seconds idle, a statement of it after fifteen and a wait for a lock after five.
- `events`: in a project (`project_id`) or to the workspace itself (null: who joined, who was made what, what became of the categories); `kind` (the package's `EVENT_KINDS`), the `actor` (a person, or nobody for the console itself), the `agent` the actor acted through (the run's agent for what a run did, else the name of the token presented;
  null when a person acted themselves), the `task`, the `decision`, the `run`, the `document` and the `goal` it is about, and `data`, what a feed shows without asking for the subject.
  Append-only.
  **Numbered** (`bigint generated always as identity`) rather than keyed by uuid: the feed is read from a number on, and a number says where.
  Inserted by `recordEvent` alone, under the lock of the feed's order (`feed_order.events`), and read by number no further than its settled end ([ADR-0125](../../docs/adr/live-pages.md)).

How it behaves:

- **A project** is made by an administrator ([ADR-0045](../../docs/adr/workspace.md)), who is listed as its owner; the key is checked unique under the lock on the workspace row (`project.key_taken`).
  What a person is in a project (`findProjectFor`, `listProjectsFor`): an administrator is an owner of every project; a person listed is what the row says; everyone of the workspace is a member of a project open to it; anyone else does not see it, and a project not seen is not found.
  Members are listed, changed and removed by an owner (`addMember`, `updateMember`, `removeMember`), each with its event; a project may be left with no owner listed, and the administrators own it then.
  A worker of a task must be one who may work in the project (`mayWorkIn`), checked when they are put on it.
- **Writing a task** bumps the project's counter under the row lock the update takes, so two tasks written at once get two numbers.
  The parent must be a task of the project, with no loop (`checkParent` walks up the chain, at most 50 deep).
- **Changing a task** is one transaction: a move from one state to another is a `task.moved` event with `from` and `to`; the rest is one `task.updated` event naming the `fields`.
  A patch that changes nothing writes nothing.
  The category is named by its key and resolved to its row (`task.invalid_category`), the goal must be the project's (`task.invalid_goal`), and the due day not before the start (`task.invalid_dates`).
  The moments follow the moves ([ADR-0019](../../docs/adr/board.md)): the first move past `ready` sets `started_at`, a move to `done` sets `done_at`, and a move back out of `done` clears it; a run taking a task moves it, so an agent's start is kept the same way.
  The workers are read with the task, aggregated as JSON in the same query, and set whole (`setWorkers`): the newcomers are checked and put on, those left out taken off, the rest keep their place, and the same people in another order are no change.
  The board is narrowed (`listTasks`) by state, by whether a task is open, by category, goal and worker, by having no worker, by the words of the title (`titleMatches` in `search.ts`: every word a substring whatever the case; a number finds the task of it) and by a day it is due by; `listTasksOf` reads the open tasks a person is at work on across the projects they may see, for their own page.
  A task is put away and brought back whatever its state (`archiveTask`, `restoreTask`; [ADR-0030](../../docs/adr/board.md)), or every done or dropped one of a goal at once (`archiveTasksOfGoal`), each a `task.archived` or `task.restored` event;
  `listTasks` leaves the tasks put away out unless the filter asks for them alone ([ADR-0029](../../docs/adr/board.md)).
- **The categories** (`categories.ts`) are the workspace's: made, changed and removed by key under the lock on the workspace row, bounded (`category.too_many`), kept while a task is sorted into them (`category.in_use`), and told to the workspace's own feed.
  `seedCategories` gives a new workspace the usual kinds.
- **A goal** (`goals.ts`) is set and changed in its project with its event; `listGoals` reads a page of the roadmap in the order a page shows it, narrowed by state, by whether a goal is open, by category and by the words of the title, and every read counts the goal's tasks by state in the same query, so that progress is as current as the board.
- **Raising a decision** numbers its options from `1`.
  Raised from a run (`console ask`), the decision is about the run's task and the run waits.
  **Answering** one takes the row for update, refuses a decision already answered (`decision.answered`) or an option not its own (`decision.no_such_option`), tells the board which label was chosen, and lets a run that waited go on, unless another decision of its still waits.
  Who answers one with a `cost` is `answersCostsOf` of the policy alone ([ADR-0374](../../docs/adr/agent-conduct.md)): `costAnswerersOf` (`src/db/queries/who-answers.ts`) reads them, in the transaction that addresses or answers it, and for what a reader is told.
  Whatever changes who they are runs in `whereAnswerersMove`, beside it, which addresses anew in the same transaction what it leaves with nobody who can answer; `who-answers.test.ts` looks for a change that does not.
- **A document** is written at its path (`writeDocument`): the first write makes the page at version 1, under the lock on the project's row so that two first writes at one path cannot both succeed;
  the next takes the page's row for update, refuses an archived page (`document.archived`), a write from a version the page has moved on from (`document.conflict`) and one too many (`document.too_many_versions`), and writes nothing for a page that would not change.
  Every version is a row of its own; the links the body makes are recorded in place of the last ones (`recordLinks`, which the tasks and the decisions call for their texts too); the event names the path, the title and the version.
  Archiving and restoring (`setArchived`) change `archived_at` and tell the board.
  A folder's listing (`listDocuments`) is what the paths say: the pages whose path has no further slash after the folder's prefix, and the first segment after it for the folders.
  The search (`searchDocuments`) is the database's own, `websearch_to_tsquery('simple')` against the kept vector, with the title and the path by substring beside it, ranked.
  A file is attached (`attachFile`) as a run hands one in, bounded per page.
- **The rules** ([ADR-0023](../../docs/adr/agent-instructions.md), [ADR-0120](../../docs/adr/agent-instructions.md)) are the console's, which are the package's text and are written to no row, and what is added to them on the page `rules` (`rules.ts`):
  `readRules` answers what holds in a scope, at the workspace the console's rules with the page written and not put away as what the organization adds (whole in `body`, apart in `own` and `added`), and in a project its page or none;
  `writeRules` writes what is added as a version of the page, bringing one that was put away back, and at the workspace takes a text that carries the console's rules whole, `{language}` filled or not, for what stands before and after them (`addedRulesOf`), putting the additions away where nothing does; `archiveRules` puts them away.
  A page of the workspace's own takes the lock on the workspace's row on its first write, records no links, and is listed and searched nowhere; the folders and the search leave the page `rules` out in a project too.
- **A decision's record** grows (`updateDecision`): the context or what followed, by anyone who works in the project, with the links of its texts kept both ways and a `decision.updated` event naming the fields.
- **A decision that waits is addressed anew** (`addressDecision`, [ADR-0096](../../docs/adr/decisions-and-notifications.md)):
  the row is taken for update, a decision answered already (`decision.answered`) or raised by a plugin (`decision.plugin_addressed`) is refused, everyone named must pass `mayWorkIn`, and `decider_id` and `decider_ids` are written with a `decision.addressed` event that carries the logins it is for now and the ids named anew, which is what the board's wakes read.
  The plugin that raised a decision is read by a query of its own there: inside a query nested in a select of one table, a column of that table is written without the table's name and would be read as the inner one's.
- **A run** begins when an agent takes a task (`startRun`): the task is locked and must not be done or dropped (`run.task_closed`);
  a run open on it is taken over, ended as `abandoned` with a summary that names nobody and a `run.taken_over` event by who took over, naming the agent that was at it ([ADR-0020](../../docs/adr/runs-and-reviews.md));
  and the task becomes the person's and `in_progress` through `updateTaskIn`, in the same transaction, with the task's own events.
  Reports and artifacts are bounded per run; only the run's person adds them, and only while the run is open (`run.not_yours`, `run.over`); each, and a decision raised through the run, sets `last_heard_at`.
  The listings of tasks, decisions and runs take a `limit` and an `offset` and say whether there is `more`, by reading one row past the page.
  A file handed in goes to the blob store first, under its hash, and the artifact row is written in the transaction with its event; a failure between the two leaves bytes nothing refers to, which costs space and nothing else.
  Ending a run (`endRun`) is the agent's `finish` or `fail`, or a person giving up on it, and the console's own pass ends one it has not heard from (`endUnheardRuns`).
  No end leaves a task at work behind it ([ADR-0114](../../docs/adr/runs-and-reviews.md)): a finished or a failed run puts a task that is `in_progress` up for review, and an abandoned one puts it back to `task_state_before`, `ready` where the run kept none;
  only a task still `in_progress` with no other run open on it, in the same transaction, as a `task.moved` by whoever ended the run and by nobody for the console.
  Both lock the task's row before the run's, the order `startRun` locks them in.
- **A project's image** for its mark (`setProjectIcon`) goes to the blob store by its hash like a file handed in, and the row names the hash and the kind the bytes were found to be by their first bytes; the same image again writes nothing, and taking it away leaves the bytes in the store, as nothing is ever deleted from it.
  Under `/api` every answer is `no-store` unless the handler said how long it may be kept: the image is, by its hash.
- **Events** are written in the transaction of the change they record, with the project it happened in and the agent the actor acted through (`Actor`: a person's id, and the agent's name when they act with a token;
  a run's events name the run's agent), and `pg_notify('console_events', '')` goes out with the commit: a process that listens asks for what is after the last number it saw, and the payload says nothing.
  `listEventsAfter` reads a page of one scope from a number on, a project's or the workspace's own, narrowed to a task, a run or a decision when asked, and says whether there is more.
  Every such read ends at the feed's settled end (`settledEnd` in `event-order.ts`), the highest number below which no change is still under way, so that whoever comes back with a number has passed over nothing ([ADR-0125](../../docs/adr/live-pages.md)).
- **A role** is the database's ([ADR-0244](../../docs/adr/workspace.md)): written at sign-in only where the operator granted it to a login nobody had signed in with, a listing whose `role` is `admin` (`waitingAdminGrant`, which `savePerson` uses up), and otherwise kept;
  the operator grants and takes it back with the role `admin` (`src/roles/admin.ts`, `grantAdministrator` and `revokeAdministrator` in `src/db/queries/admins.ts`), under the lock on the workspace row, as nobody, and the `api` role says at start when nobody administers, and whichever reads who is in when a reading took the last one out (`src/auth/administrators.ts`);
  `updatePersonRole` changes it under the lock on the workspace row, refuses to take the last administrator away (`person.last_admin`; `src/db/queries/administering.ts` alone says who counts as one, whoever asks), and tells the board (`person.role_changed`).
  An administrator changes a role signed in or through their agent's token ([ADR-0021](../../docs/adr/sign-in.md)).
- **A work email** ([ADR-0069](../../docs/adr/workspace.md)) is written by an administrator (`updatePersonEmail`),
  one per workspace (`person.email_taken`), and at every sign-in at Google from the address Google vouches for (`savePerson`), which takes it off whoever else held it, so that a sign-in never fails on the unique index.
  Both take the lock on the workspace row before any person's, so that the two never deadlock; the sign-in's is `for no key update`, as is its lock on the person, which holds up nothing that merely refers to either row, an event, a task, a session, and waits on none of it.
  Each address that changes tells the board (`person.email_changed`, the login and whether one is set, never the address).
- **A token is its person.**
  `Access.person` resolves `Authorization: Bearer` before it looks at a cookie, and a token that is nothing is refused whatever cookie travels with it; membership is checked the same way.
  A token cannot make, list or remove tokens (`auth.session_required`), except to give itself up (`DELETE /api/v1/me/token`).
  A person holds at most `MAX_TOKENS_PER_PERSON` live tokens, counted under the lock on their row (`createToken`).
- **Quotas** bound what a runaway script could grow without end, each counted under the lock the write takes anyway: the projects of the workspace (`createProject`, `project.too_many`), the tasks, goals, decisions and pages of a project (`task.too_many`, `goal.too_many`, `decision.too_many`, `document.too_many`;
  the counts include what is put away, since nothing is deleted) and the runs on a task (`run.too_many`), at the package's bounds (`MAX_PROJECTS_PER_WORKSPACE` and the rest), which the `api` role takes as `quotas` and the tests narrow; the streams of the live feed are counted per person and per process by `LiveFeed` (`feed.too_many`).
  The one bound the deployment sets itself is the bytes of a project's files together (`PROJECT_FILE_BYTES_AT_MOST`, `fileBytesOf` in `db/queries/files.ts`: every file handed in, put in a comment or attached to a page, by its size), asked before the bytes are kept rather than under a lock, so that a file over the bound costs nothing; refused as `project.too_many_bytes`.
- **Expired sessions, tokens and connection requests** are removed by the worker's sweep (`sweepSessions`, `deleteExpiredTokens`, `deleteExpiredConnectRequests`, every fifteen minutes; the `api` role does it too with `WORKER_IN_PROCESS`);
  every read checks the time itself, so the sweep only keeps the tables small; a token goes three days after its end, for its holder to be told of it until then ([ADR-0404](../../docs/adr/what-broke.md)), and one made without an expiry is never swept.
  A session past its time is first marked as a past sign-in, expired when its time ran out and without its hash, and removed `SESSION_HISTORY_DAYS` after it ended, as every past sign-in is; with `SESSION_HISTORY_DAYS=0` it is removed at once, as before (ADR-0256).
- **Closed tasks long untouched** are put away by the worker's archivist (`archiveStaleTasks`, every hour: the tasks done or dropped and not touched for `TASK_ARCHIVE_AFTER_DAYS`, at most five hundred a pass, each with a `task.archived` event that names no actor; the `api` role does it too with `WORKER_IN_PROCESS`); `0` turns it off.
- **The transcript's months that are past** are put away by the worker's transcript archivist (`putAwayMonths`, every hour: a month that ended, whose sessions all ended, `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ago, or, left open, were last heard from as long ago, has its partitions detached and kept, ADR-0230 and ADR-0231; the `api` role does it too with `WORKER_IN_PROCESS`); `0` turns it off.
- **The workspace** is found when first needed, by any role, and kept; a failure to find it is not kept, so a request that comes before the database is reachable fails on its own and the next asks again.

Not here yet: the job queue's own schema, which arrives with the first job.

### The control database

Where a deployment holds several workspaces ([ADR-0363](../../docs/adr/workspaces.md)), a second database keeps the seven tables below and no table of the board's; each workspace's own database holds the model above, whole.

| Table | What a row is | Keys and indexes |
|---|---|---|
| `workspaces` | A workspace of the deployment: its short name (`slug`), what its board is called, the `host` it answers at, where its database is and what opens it, its `state` and how far its schema is. | unique `slug`, `host`, `database_name` |
| `operator_audit` | What an operator did: the act, the workspace it was done to, how it ended (`done`, `refused`, `failed`) and names and counts of it (`detail`). Written once. | `(at)`, `(workspace_id, at)` |
| `operators` | A login that operates the deployment ([ADR-0367](../../docs/adr/workspaces.md)): where it is one (`provider`), the account that first signed in with it, null until then, and when it was granted and taken back. | unique `(provider, lower(login))` and `(provider, account_id)`, each while it stands |
| `operator_sessions` | An operator signed in at the front door: the hash of what their browser holds, and its end. | unique `token_hash` |
| `workspace_identities` | That an account signs in to a workspace ([ADR-0368](../../docs/adr/workspaces.md)): the provider, and its own id for the account; no login and no name. Goes with the workspace. | `(provider, account_id, workspace_id)` |
| `workspace_invitations` | An invitation to make a workspace ([ADR-0368](../../docs/adr/workspaces.md)): the hash of its code, its set of limits, the one login it is for where it is for one and while it opens, what the operator who made it noted, its end, when it was taken back, the workspace it made, the account that made it until that account signs in there, and when somebody was last sent away with it and why. | unique `code_hash` |
| `meta` | A fact of the deployment by its key: the board's schema a rollout is bringing every workspace to (`schema_target`). | `key` |

- `workspaces`: `database_name` is the workspace's database and the role that signs in to it, one name for both, the control database's role owning the database, `cw_` and sixteen hexadecimal digits drawn at random ([ADR-0364](../../docs/adr/workspaces.md)).
  `database_password_sealed` is the role's password and `secret_sealed` the workspace's own secret, each sealed under the deployment's secret for a purpose of its own; `secret_previous_sealed` is the one it had before while a rotation of its own lasts, and `database_url_sealed` the whole address of a database kept elsewhere, which nothing writes yet.
  `blob_prefix` is what every key of its files begins with in the bucket, `w/` and its id, or where they lay already for a console that was taken in.
  `adopted_from` is what the database of such a console was called before it had the workspace's name; null for a workspace made here ([ADR-0370](../../docs/adr/workspaces.md)).
  `state` is `making` until everything of it was made, or taken in, and read back, then `active`; `suspended` while it is kept and changed by nobody, `closed` while it is kept and opened by nobody, since `closed_at`, and `deleting` while it is taken away.
  `still_since` is when it was last served, through a suspension and the closing after it: its time stands still from there ([ADR-0407](../../docs/adr/workspace.md)); null while it is served.
  `schema_version` and `migrated_at` are the board's migration last applied to its database, written at its making and by each rollout that brought it further ([ADR-0369](../../docs/adr/workspaces.md)).
  `limit_set` names the set of bounds the workspace is held to, null for the deployment's `default`; `limits` holds bounds of its own over that set's, by the names of the console's quotas, and `limits_until` the moment they end, null for without end ([ADR-0365](../../docs/adr/workspaces.md));
  `admin workspace limits` and the operator's pages alone write them, and they are read by a schema: what does not read gives nothing.
  `making_step`, `making_at` and `making_stopped_at` say how far its making is, when that step began, and when it stopped, null once it is made.
- `operator_audit`: a trigger refuses every update, delete and truncate, its owner's and a superuser's alike.
  `workspace_id` references nothing, since the record outlives its workspace; `operator_id` is null for an act run from the image's `admin` role; `detail` never holds a secret, nor the login of anybody but an operator.
- `workspace_identities`: a list to find a workspace by, and no membership.
  A sign-in adds its row, and the worker brings a workspace's rows to what its own `people` say, at the start of its jobs and every five minutes while they run.
- `workspace_invitations`: `workspace_id` references nothing, so that an invitation stays used where its workspace is taken away; it is written with that workspace's row, and with it who used it.
  `note` is what tells one open link from another on the operator's page, and is in no record; it goes with the invitation, or with the workspace that was made.
  A login is taken from the row as it is used or taken back, and by the worker once it is over; the account that used it as soon as `workspace_identities` has it for that workspace, and with the workspace.
  The worker removes a row a month after its end.
- `operators`: a grant taken back stays as a row with its `revoked_at`, so that the record goes on naming who did what; its sessions are deleted with it.
