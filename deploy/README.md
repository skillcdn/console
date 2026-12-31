# deploy/

Everything needed to build the image, to run it on one machine, and to hand it to whatever else runs it.
The image of each release is published beside the repository, and a script installs it on one host, from a bundle where there is no internet ([ADR-0092](../docs/adr/deploy.md)).
What is built from and run is named by its digest, and the image of a release is attested as built by the release workflow ([ADR-0249](../docs/adr/deploy.md)).
A deployment's own registry, pipeline, infrastructure definitions, DNS, TLS and rollout live outside this repository ([ADR-0002](../docs/adr/deploy.md), [AGENTS.md](../AGENTS.md) rule 8).

## Where to begin

| You want to | Read |
|---|---|
| run it on one machine, or where there is no internet | [The smallest install](#the-smallest-install-and-a-closed-network): a script does it, signing in and the first administrator with it |
| run it on a cloud or a platform of your own | [What a platform must provide](#what-a-platform-must-provide), [Environment contract](#environment-contract), [The bucket](#the-bucket), [Behind a reverse proxy](#behind-a-reverse-proxy), then [Signing in](#signing-in) and [The first administrator](#the-first-administrator); on AWS behind Cloudflare an agent does all of it ([The reference deployment](#the-reference-deployment)) |
| move to a newer release, back up, restore, or change the host | [upgrading.md](upgrading.md) |
| put your own pages or plugins in | [A custom console in the image](#a-custom-console-in-the-image), [Plugins in the image](#plugins-in-the-image) |
| run agent accounts that have no machine | [Agent accounts at the console](#agent-accounts-at-the-console) |
| open one console to many people | [A shared console](#a-shared-console) and the two sections after it |
| serve several organizations from one deployment | [workspaces.md](workspaces.md), and [moving.md](moving.md) for a workspace that leaves or a console that comes in |
| see who built an image | [Verifying a release](#verifying-a-release) |
| build, test or release the image itself | [releasing.md](releasing.md) |

| File | Purpose |
|---|---|
| [`Dockerfile`](Dockerfile) | The one multi-stage image, from a base named by its version and its digest; its role is selected by the container command ([The image](#the-image)). |
| [`compose.yaml`](compose.yaml) | The smallest install: the image next to PostgreSQL on one machine, the worker inside the api, the files in the database, the packs read from a directory. |
| [`install.sh`](install.sh) | Makes the smallest install on one host and moves it to another release ([Installing with the script](#installing-with-the-script)). |
| [`bundle.sh`](bundle.sh) | Makes the bundle an installation without internet is made from ([An installation without internet](#an-installation-without-internet)). |
| [`restore.sh`](restore.sh) | Restores a backup of the smallest install beside the board that is live, which it puts aside and never removes, and undoes that ([upgrading.md](upgrading.md#restoring-a-backup)). |
| [`compose.dev.yaml`](compose.dev.yaml) | What developing and the integration tests need: PostgreSQL 18 on `127.0.0.1:5433`, one for the tests on 5434 held in memory, and a bucket with the S3 API on 7070. No topology to run a console on. |

## The image

One multi-stage image, non-root, production dependencies only, no secrets and no configuration baked in.
It carries the server, the migrations and the default UI (`WEB_ROOT=/app/web`;
set it to an empty value to run without a UI), and the console's own skills as a pack served from the machine, at `/app/packs/skillcdn/console` under `SKILLS_DIR=/app/packs` ([ADR-0031](../docs/adr/pack.md)), with an organization's packs mounted beside it;
the pack is the manifest, the skills and the documents, with the files of the repository their pages link to, each at its own path, so that it reads in a deployed console as it reads at a deployment, with no link that leads nowhere (`pnpm check:skills` holds the image's copies to the links).
It writes nothing to its own filesystem at runtime, so a platform may mount the root filesystem read-only.
The image of each release is published as `ghcr.io/skillcdn/console:<version>`, the package's version, and `latest`, for `linux/amd64` and `linux/arm64` ([Building a release](releasing.md#building-a-release)), with an attestation of who built it ([Verifying a release](#verifying-a-release)): the console as this repository has it, with the default pages and no plugin.
The container command selects the role:

```sh
docker build -f deploy/Dockerfile -t skillcdn-console .    # from the repository root
docker run --rm --env-file .env skillcdn-console migrate    # one-off role, before a new version rolls out
docker run --rm --env-file .env skillcdn-console admin grant <login>    # one-off role, the first administrator
docker run --rm -p 11199:11199 --env-file .env skillcdn-console api
docker run --rm --env-file .env skillcdn-console worker
docker run --rm --env-file .env -v runner-data:/app/runner -e RUNNER_DATA_DIR=/app/runner skillcdn-console runner    # where the console runs agent accounts itself
```

## Environment contract

The console is configured only through environment variables.
[`.env.example`](../.env.example) is the source of truth; this table adds what operators need to know.
Both are updated in the same change as the config module.
A variable that is set to an empty value counts as unset; a value that does not parse stops the process at boot with exit code `78` and the names of the variables at fault, never their values.

| Variable | Roles | Required | Secret | Notes |
|---|---|---|---|---|
| `NODE_ENV` | all | no | no | The image sets `production`. |
| `LOG_LEVEL` | all | no | no | Default `info`. |
| `HOST`, `PORT` | `api` | no | no | Defaults `0.0.0.0` and `11199`. |
| `SHUTDOWN_GRACE_SECONDS` | `api`, `worker`, `runner` | no | no | Default `20`: how long a process told to stop may take to end. The platform's own bound for a stop has to be longer, by a second or more: it kills what still runs then, and its default may be shorter (docker's is ten seconds: `docker run --stop-timeout`). [`compose.yaml`](compose.yaml) keeps five seconds above whatever is set here. |
| `HTTP_KEEP_ALIVE_SECONDS`, `HTTP_REQUEST_TIMEOUT_SECONDS` | `api` | no | no | Defaults `65` and `60`. See [Behind a reverse proxy](#behind-a-reverse-proxy). |
| `ACCESS_LOG` | `api` | no | no | Default `true`: one log line per request, probes excluded, with the client address and the user agent and never the query string. Keep the log only as long as your privacy policy says, or turn it off. |
| `TRUSTED_PROXIES` | `api` | no | no | Addresses or CIDR networks whose forwarding headers are believed. Default: none. |
| `CLIENT_IP_HEADER`, `REQUEST_ID_HEADER` | `api` | no | no | Defaults `x-forwarded-for` (or what `PROXY_HEADERS` names) and `x-request-id`. Read only from trusted proxies. |
| `CLIENT_COUNTRY_HEADER`, `CLIENT_REGION_HEADER`, `CLIENT_CITY_HEADER` | `api` | no | no | The headers in which a trusted proxy or CDN names the client's country (ISO 3166-1 alpha-2), region and city ([ADR-0241](../docs/adr/sign-in.md)). A person sees the place with the address beside each of their sessions and beside a request to connect ([ADR-0240](../docs/adr/sign-in.md)); it decides nothing. Default: none, and the address is shown alone. |
| `PROXY_HEADERS` | `api` | no | no | The proxy in front, whose headers are named at once: `cloudflare` (`cf-connecting-ip`, `cf-ipcountry`, `cf-region`, `cf-ipcity`) or `cloudfront` (`cloudfront-viewer-address`, `cloudfront-viewer-country`, `cloudfront-viewer-country-region-name`, `cloudfront-viewer-city`). A header named in the settings above wins over the set. Default: none. Still read only from `TRUSTED_PROXIES` ([Behind a reverse proxy](#behind-a-reverse-proxy)). |
| `DATABASE_URL` | all | yes, or `CONTROL_DATABASE_URL` | **yes** | PostgreSQL connection string. |
| `DATABASE_POOL_MAX` | `api`, `runner` | no | no | Default `10` connections per process. Refused with `CONTROL_DATABASE_URL`, where `WORKSPACE_POOL_MAX` is set. The plugins' calls on `ctx` hold half of them at most, one at least ([ADR-0239](../docs/adr/plugins.md)). |
| `DATABASE_CA` | all | no | no | The authority the database's certificate is checked against, as PEM, one certificate or a bundle, where the platform's authority is its own: the chain and the host name are verified, as `sslmode=verify-full` does. For a platform that hands a container no files; also as `DATABASE_CA_FILE`. With it, `DATABASE_URL` carries no `ssl` parameters of its own. |
| `CONTROL_DATABASE_URL` | all | no | **yes** | In place of `DATABASE_URL`, never beside it: the control database of a deployment that holds several workspaces ([Several workspaces](workspaces.md)). With it `PUBLIC_URL` and `AUTH_SECRET` are required. Its form is held at boot: one host, a user and a password before it, a database after it, none of them among the parameters. Also as `CONTROL_DATABASE_URL_FILE`. |
| `WORKSPACE_HOST_PATTERN` | `api`, `admin` | no | no | Read only with `CONTROL_DATABASE_URL`: the host a new workspace is given where none is said, `{label}` standing for its short name (`{label}.console.example.com`). Without it nobody is invited to make one. |
| `WORKSPACE_CONNECTION_LIMIT` | every role | no | no | Read only with `CONTROL_DATABASE_URL`: how many connections a workspace's database user may hold at once, default `50`. A process that would hold more by itself is refused at its start ([Several workspaces](workspaces.md)). It reaches a workspace's user when the workspace is made; `admin workspace check` says, as a thing to know, one that holds another. |
| `WORKSPACE_POOL_MAX`, `WORKSPACE_IDLE_SECONDS`, `WORKSPACES_AWAKE_AT_MOST` | `api`, `runner`; the last `worker` too | no | no | Read only with `CONTROL_DATABASE_URL`: what one process keeps of the workspaces it serves ([Several workspaces](workspaces.md)). Defaults `4` connections a workspace, two at the most in the `runner`, `300` seconds unused before they are closed, `100` workspaces kept at once, which is also of how many at once a process runs the worker's jobs or accounts. |
| `ADOPT_DATABASE_URL`, `ADOPT_AUTH_SECRET` | `admin` | no | **yes** | Read only with `CONTROL_DATABASE_URL`, and by `admin workspace adopt` alone: the address of the database of the single console it takes in, signed in as the plain role that owns it and never as a superuser, and the `AUTH_SECRET` that console ran with ([moving.md](moving.md)). Set for that one run. Also as `ADOPT_DATABASE_URL_FILE` and `ADOPT_AUTH_SECRET_FILE`. |
| `WORKSPACES_PLUGIN_HOSTS_AT_MOST` | `api`, `worker`, `migrate` | no | no | Read only with `CONTROL_DATABASE_URL`: how many plugin hosts one process has up at once, every workspace's together ([Several workspaces](workspaces.md)). Default `8`, `2` at least. |
| `WORKSPACE_NAME` | `api`, `worker` | no | no | What the board is called, on its pages and wherever the console names itself. Refused with `CONTROL_DATABASE_URL`, where each workspace is named as it is made. Conventionally whom it is for, then Console: `Acme Console`, `Jin Console`. Up to 100 characters, one line. Default `Console`. The workspace is made at boot and renamed from here. A name given on the Settings page stands over this one until another is set here. |
| `WORKER_IN_PROCESS` | `api` | no | no | Default `false`. `true` makes the `api` role carry the worker's work itself, for an install with one container and no `worker`; the plugins' hooks and jobs then run in the `api` role's plugin hosts, else in hosts the `worker` role spawns of its own, which needs `PLUGINS_DIR` set for it as well. With `CONTROL_DATABASE_URL` it is the work of every workspace ([Several workspaces](workspaces.md)). |
| `RUNNER_DATA_DIR` | `runner` | with the role | no | The folder of the role's volume ([Agent accounts at the console](#agent-accounts-at-the-console)). Without it the role runs and no account works: the account's page says that the console was given nowhere to keep the product's command. |
| `RUNNER_REGISTRY_URL` | `runner` | no | no | Default `https://registry.npmjs.org`. The registry of packages the products' commands are fetched from, or a mirror of it: each is held to a digest written in the image, whoever answers. |
| `RUNNER_CALLS_AT_ONCE`, `RUNNER_CALLS_A_WORKSPACE` | `runner` | no | no | Defaults `8` and `4`: how many calls of the products run at once, in all and of one workspace; turns leave one of each to the calls that hand a message over, where there is more than one. Each is a process of its own. |
| `TASK_ARCHIVE_AFTER_DAYS` | `worker` (`api` with `WORKER_IN_PROCESS`) | no | no | Default `30`. How many days after a task was done or dropped, and last touched, the console puts it away ([ADR-0029](../docs/adr/board.md)): out of the board and the lists, open by its number. `0` never puts a task away. |
| `RUN_ENDED_AFTER_HOURS` | `worker` (`api` with `WORKER_IN_PROCESS`) | no | no | Default `12`. How many hours a run goes unheard, and not waiting for an answer, before the console ends it as abandoned ([ADR-0041](../docs/adr/runs-and-reviews.md)), so that an agent closed with its terminal leaves no run open for ever. `0` never ends a run. |
| `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` | `worker` (`api` with `WORKER_IN_PROCESS`) | no | no | Default `30`. How many days after the last session of a month of the transcript ended, and the month itself, the console puts the month away ([ADR-0230](../docs/adr/transcript-and-usage.md); [The transcript of a month that is past](#the-transcript-of-a-month-that-is-past)): its partitions detached and kept in the database. |
| `PROJECT_FILE_BYTES_AT_MOST` | `api` | no | no | The most bytes the files of one project may hold together, handed in by runs, put in comments and on decisions and attached to pages, each counted by its size: one more is refused (`project.too_many_bytes`) before any byte is kept, and nothing is deleted on its own. Unset: no bound. For [a shared console](#a-shared-console). |
| `WORKSPACE_LIMIT_SETS` | all | no | no | Named sets of bounds on what a workspace holds as a whole and on how much of a process it takes, as a JSON object: [What a workspace may hold](#what-a-workspace-may-hold). One that does not read stops the process at boot. Unset: no set, and nothing bounded that was not before. |
| `PUBLIC_URL` | `api`, `worker` | no | no | The origin people use, such as `https://console.example.com`, without a path. Required for signing in: it is where a provider sends people back, what the session cookie is bound to, and what requests that change something must come from. See [Signing in](#signing-in). |
| `GITHUB_CLIENT_ID` | `api`, `worker` | no | no | The client id of the GitHub OAuth app (or GitHub App) people sign in through. With `GITHUB_CLIENT_SECRET`: both or neither. |
| `GITHUB_CLIENT_SECRET` | `api`, `worker` | no | **yes** | Its client secret. |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_ORG` | `api`, `worker` | no | the key: **yes** | The organization at GitHub whose members are all in, read through a GitHub App installed on it with the organization permission Members, read-only ([ADR-0022](../docs/adr/workspace.md)): the app's id (or its client id), its private key as PEM (also as `GITHUB_APP_PRIVATE_KEY_FILE`), and the organization's login. All three or none, with the GitHub client. |
| `AUTH_SECRET` | `api`, `worker` | no | **yes** | The deployment's own secret, which everything the console seals is keyed from: a sign-in in flight, the pack tokens of the workspace and of its projects, a plugin's secret settings, every value of an agent account's secret store ([ADR-0087](../docs/adr/agent-secrets.md)) and the secrets offered to one while they wait, and the grant the Workspace's directory is read with. |
| `AUTH_SECRET_PREVIOUS` | wherever `AUTH_SECRET` is set | no | **yes** | The secret the deployment had before, while a rotation lasts ([ADR-0127](../docs/adr/deploy.md)): what it sealed is still opened, and nothing is sealed with it. The bounds of `AUTH_SECRET`; a configuration error without `AUTH_SECRET` or equal to it. |
| `GITHUB_WEB_URL`, `GITHUB_API_URL` | `api` | no | no | Defaults `https://github.com` and `https://api.github.com`. GitHub Enterprise Server: `https://<host>` and `https://<host>/api/v3`. |
| `GOOGLE_CLIENT_ID` | `api`, `worker` | no | no | The client id of the OAuth client registered at Google for signing in. With `GOOGLE_CLIENT_SECRET`: both or neither. |
| `GOOGLE_CLIENT_SECRET` | `api`, `worker` | no | **yes** | Its client secret. |
| `GOOGLE_WORKSPACE_DOMAIN` | `api`, `worker` | no | no | A Google Workspace domain whose accounts are all in, as Google vouches for them at sign-in; also the domain offered at the account picker. Needs the Google client. Once an administrator connects the Workspace's directory on the Settings page, whoever is suspended, archived or deleted there is out within ten minutes ([Signing in](#signing-in)). Taken out, its people are out on the next request. |
| `ADMINS` | `api` | no | no | Given up ([ADR-0244](../docs/adr/workspace.md)): who administers is the database's, kept on the People page, and the first is made with the role `admin` ([The first administrator](#the-first-administrator)). |
| `SESSION_TTL_DAYS` | `api` | no | no | How long a browser stays signed in without being used, and a command signed in as the account itself (`console login --self`, an agent account's own command): kept while used, ended when left unused this long. Default `30`. |
| `SESSION_HISTORY_DAYS` | `api`, `worker` | no | no | How many days a session that ended is kept as a past sign-in, which its member reads on their sessions page with how it ended ([ADR-0256](../docs/adr/sign-in.md)): what the session kept, the addresses, the places and what the browser said it is, without the hash of its token, which is removed at the end. |
| `TOKEN_DAYS_AT_MOST` | `api` | no | no | The most days a token for an agent may be good for, when the organization requires an expiry: a token that would not expire, or would outlast it, is refused wherever one is made, and the pages offer only what is allowed. Unset: a person chooses, up to a year or never. |
| `WEB_ROOT` | `api` | no | no | Directory of a build of the UI: the default one, or [the organization's own](#a-custom-console-in-the-image). The image sets `/app/web`; set it to an empty value to run without a UI. A directory without an `index.html` is a configuration error. |
| `SKILLCDN_URL` | `api` | no | no | The origin of the SkillCDN deployment the organization's skills are read through. Default `https://skillcdn.ai`. |
| `SKILLS_ADDRESS` | `api` | no | no | The address of the organization's skills, as the standard spells one: at that deployment (`/gh/<owner>/<repo>`, with `@<ref>` and a path when needed), or a pack read from `SKILLS_DIR` (`/local/<owner>/<name>`); what a project shows when it names no address of its own on its Settings page. Unset: such a project's Skills page says there is no address yet. |
| `SKILLS_DIR` | `api` | no | no | The directory the packs of `local` addresses are read from, laid out as `<owner>/<name>`, each a directory in the SkillCDN Format, read with the reading rules a deployment applies and asked of no deployment ([ADR-0031](../docs/adr/pack.md)). The image sets `/app/packs`, where the console's own skills are at `skillcdn/console`; an organization mounts its packs beside it. |
| `PLUGINS_DIR` | `api`, `worker`, `migrate` | no | no | The directory the image installed the plugins into ([Plugins in the image](#plugins-in-the-image); [ADR-0049](../docs/adr/plugins.md), [docs/specs/plugins.md](../docs/specs/plugins.md)): a `package.json` naming each as a dependency, each under `node_modules/<name>`, as `npm ci --omit=dev --ignore-scripts` lays them out. |
| `PLUGIN_MEMORY_MB_AT_MOST` | `api`, `worker`, `migrate` | no | no | Default `256`. The memory the thread of one plugin may hold, in megabytes, and 256 more with the bytes it holds, which are outside its heap; a thread that grows past either is ended with its plugin's host, which is started anew, and nothing else is. |
| `PLUGIN_FILE_BYTES_AT_MOST` | `api` | no | no | The most bytes the files of one plugin may hold together. Unset: no bound. |
| `S3_ENDPOINT` | `api`, `worker`, `migrate`, `admin` | no | no | The origin of the store with the S3 API that files go to, such as `https://s3.us-east-1.amazonaws.com`. With `S3_BUCKET`: both or neither. Unset: the bytes of files are kept in PostgreSQL. See [The bucket](#the-bucket). |
| `S3_BUCKET` | `api`, `worker`, `migrate`, `admin` | no | no | The bucket, which must exist: the console makes none, and refuses to start when it is not there. |
| `S3_CREDENTIALS` | `api`, `worker`, `migrate`, `admin` | no | no | How requests to the bucket are signed. `keys`, the default: the pair below. |
| `S3_ACCESS_KEY_ID` | `api`, `worker`, `migrate`, `admin` | no | no | The access key id of the pair the console signs with. With `S3_SECRET_ACCESS_KEY`: both, required with `S3_CREDENTIALS=keys`. |
| `S3_SECRET_ACCESS_KEY` | `api`, `worker`, `migrate`, `admin` | no | **yes** | Its secret. |
| `S3_REGION` | `api`, `worker`, `migrate`, `admin` | no | no | The region the signature names. Default `us-east-1`, which a store without regions accepts. |
| `S3_SESSION_TOKEN` | `api`, `worker`, `migrate`, `admin` | no | **yes** | The token that comes with temporary credentials, when the pair is one. The console does not renew it; credentials the platform renews are `S3_CREDENTIALS=platform`. |
| `S3_KEY_PREFIX` | `api`, `worker`, `migrate`, `admin` | no | no | What every key begins with: folders ending with a slash, such as `console/`, for a bucket shared with something else. Default: nothing. |
| `S3_PATH_STYLE` | `api`, `worker`, `migrate`, `admin` | no | no | Default `true`: the bucket in the path (`endpoint/bucket/key`), which every store accepts. `false` puts it in the host (`bucket.endpoint`), as some require. |

Some variables need more than their row:

- `CLIENT_COUNTRY_HEADER`, `CLIENT_REGION_HEADER`, `CLIENT_CITY_HEADER`: Read only from trusted proxies; a region or a city is cut to 80 characters.
- `DATABASE_URL`: The console's sessions ask for no JIT compilation as they begin, by the startup parameter `options` ([ADR-0277](../docs/adr/deploy.md)).
  The connection `migrate` runs on and the listener's ask for no such setting, since neither runs a query that is compiled.
  The settings of a session go in the address: an `options` parameter of it is sent in place of the console's, and the environment's `PGOPTIONS` is not read.
  A pooler between the console and the database lets `options` through as it lets `statement_timeout` through, or ignores it (PgBouncer's `ignore_startup_parameters`), the sessions then running with JIT as the database has it;
  one that refuses it refuses every connection of the console ([ADR-0280](../docs/adr/deploy.md)).
- `TRANSCRIPT_PUT_AWAY_AFTER_DAYS`: `0` never puts a month away; otherwise `30` or more, since an administrator reads thirty days of a transcript through the console.
- `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_ORG`: Asked at sign-in, and read whole by the worker every ten minutes: those who left are out, those who returned are in.
- `AUTH_SECRET`: At least 32 characters, the same on every replica and from one release to the next: a console started with another secret, and not told the one before, opens nothing that was sealed before, and each of those values is then entered again by whoever holds it.
  Keep a copy where the deployment's other secrets are kept, and replace it as [Rotating the secret](#rotating-the-secret) says, never by changing it alone.
  Sessions and tokens are kept as hashes and do not depend on it: a new secret signs nobody out.
  Signing in exists only when this, `PUBLIC_URL` and at least one provider's client id and secret are set; setting some of them is a configuration error.
- `AUTH_SECRET_PREVIOUS`: Set, the `api` says so at every start; it is taken out once `migrate reseal` answers `left: 0`, and checked first where the step says that it opened no value ([Rotating the secret](#rotating-the-secret)).
- `ADMINS`: Read once still, so that an installation that named them keeps them: the logins it names that nobody has signed in with are let in and made administrators at their first sign-in, and the `api` role logs a warning that the setting is read no more, each time it starts while it is set.
  Take the line out once they have signed in.
- `SESSION_HISTORY_DAYS`: Default `90`, from `0` to `3650`; `0` keeps none: a session is removed the moment it ends, and the next sweep removes what was kept before.
  Set it alike on every role: the `api` ends sessions and lists the past ones, and the sweep of the `worker` (the `api` with `WORKER_IN_PROCESS`) marks the sessions left unused and removes the past sign-ins older than this.
- `SKILLS_ADDRESS`: The console asks as nobody unless a SkillCDN token reads the pack: the project's own ([ADR-0028](../docs/adr/pack.md)), or, for a project that names no address, the workspace's, which an administrator sets on the Settings page or with `console workspace pack-token`;
  either is connected with a code approved at the deployment ([ADR-0036](../docs/adr/pack.md); SkillCDN 0.3.1 or later) or pasted, and needs `AUTH_SECRET` to be kept sealed; without one a private repository shows only where the deployment serves it to anyone.
- `SKILLS_DIR`: A directory that is not there is a configuration error; a pack that is not there is not found, and the deployment is not asked for it.
  Unset, or set to an empty value over the image's: a `local` address is asked of the deployment (`SKILLCDN_URL`) as every other address is, which serves one where it serves the packs of a directory of its own, and is not found elsewhere.
- `PLUGINS_DIR`: The roles read it at boot and spawn a plugin host for each plugin under Node's permission model with no environment but what Node needs.
  A directory that is not there is a configuration error; a plugin that does not read or load is failed with its reasons on the settings page, and the console boots on.
  A plugin that asks `storage:sql` gets a schema and a login role of its own, which needs the console's database user to hold `CREATEROLE` and to own the database; without `CREATEROLE` the settings page says the capability is unavailable in this deployment, and such a plugin cannot be enabled.
  Once one is provisioned, the console's schemas are closed to every role not granted them by name ([Plugins in the image](#plugins-in-the-image)).
  Unset: the console has no plugins and spawns no host.
- `S3_CREDENTIALS`: `platform`: the credentials the platform hands the container at an endpoint of its own and renews, as a task's role on ECS or a pod's identity on EKS,
  named by the platform's own variables (`AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`, or `AWS_CONTAINER_CREDENTIALS_FULL_URI` with `AWS_CONTAINER_AUTHORIZATION_TOKEN` or its `_FILE`), which the console reads only then ([ADR-0018](../docs/adr/deploy.md)).
  With `platform`, the keys are not set.
  With `platform`, a full address of the platform's endpoint (`AWS_CONTAINER_CREDENTIALS_FULL_URI`) is `https`, or `http` to the loopback or to the platform's own link-local addresses; any other is a configuration error.

Every secret `NAME` may also be supplied as `NAME_FILE`, so container secret mounts work.

## A custom console in the image

The default UI is a build of the package's composition with the default configuration, and the `api` role serves whatever build `WEB_ROOT` names: its files, and its page for every path that is not a file or the API's, under the same policy ([ADR-0014](../docs/adr/cli.md)).
An organization's own console, built from `@skillcdn/console` in a repository of its own ([the package's README](../packages/console/README.md#the-components-and-the-composition)), replaces the default UI by taking its place:

```dockerfile
# From the console image, the published one of a release (ghcr.io/skillcdn/console:<version>) or
# one the organization builds (releasing.md), with the build of its own console in
# place of the default UI.
ARG CONSOLE_IMAGE=skillcdn-console
FROM ${CONSOLE_IMAGE}
COPY --chown=node:node dist/ /app/web/
```

A volume mounted over `/app/web`, or `WEB_ROOT` pointing at a mounted directory, does the same without a second image.
The build is static files that the `api` role reads once at boot: a new build means a new container.
A person's own console is not the deployment's concern: a member serves one from their own machine with `console serve`, which carries its requests to this console with the member's token.

## Plugins in the image

A plugin is one npm package that adds a feature of the organization's work to the console, enabled by an administrator once it is installed ([ADR-0049](../docs/adr/plugins.md), [docs/specs/plugins.md](../docs/specs/plugins.md)).
Installing is building the image: the deployment lists its plugins in a `package.json` of its own, installs them from that list's lockfile with no install scripts into one directory, and `PLUGINS_DIR` names the directory.
The console's own image carries none; a deployment's image adds them the way it adds its own console:

```dockerfile
# From the console image, published or built by the organization, with the plugins of plugins/package.json installed
# where the console reads them. The install runs in a stage of its own, so that npm's cache stays
# out of the image; node:24 is the console's own runtime. A deployment that holds its image to
# what it reviewed names both bases by their digests, as deploy/Dockerfile names its own.
ARG CONSOLE_IMAGE=skillcdn-console
FROM node:24-bookworm-slim AS plugins
WORKDIR /plugins
COPY plugins/package.json plugins/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM ${CONSOLE_IMAGE}
COPY --from=plugins --chown=node:node /plugins/ /app/plugins/
ENV PLUGINS_DIR=/app/plugins
```

- **The list.**
  `plugins/package.json` holds `dependencies` and nothing that runs: no scripts, no other kind of dependency.
  A plugin from the registry is named at an exact version (`"console-plugin-leave": "1.2.0"`); one from a git host by a tag (`"github:acme/console-plugin-leave#v1.2.0"`), which the lockfile resolves to a commit and npm fetches as that commit's archive, so the tag must carry the built package (`dist/`, the manifest, the skills), since the install runs no `prepare`;
  a tag suits a repository of one plugin alone, and a plugin from a repository of several is named from the registry at its exact version.
  `npm install --save-exact --package-lock-only --ignore-scripts <package>@<version>` writes both files without installing anything on the machine, and `npm ci` in the build refuses a lockfile that is behind the list.
  A package in the list without a manifest is a dependency of a plugin, not a plugin; a plugin the console refuses to load (an invalid manifest, a key taken twice, a plugin API it does not serve) is listed as failed with its reasons on the settings page, and the console boots on.
- **The install is a release.**
  Adding, updating or removing a plugin changes the list and the lockfile, builds a new image and rolls it out under the deployment's own review, minimum release age and lockfile hashes: the first line of the plugins' security model ([docs/specs/plugins/security-and-limits.md](../docs/specs/plugins/security-and-limits.md), "Security model").
  Nothing installs, downloads or updates a plugin at runtime, and the image's filesystem stays read-only; a directory mounted at `PLUGINS_DIR` is read the same way, for a machine that builds no image of its own ([the smallest install](#the-smallest-install-and-a-closed-network)).
- **What runs it.**
  The `api`, `worker` and `migrate` roles each read the directory at boot and spawn a plugin host for each plugin under Node's permission model ([ADR-0238](../docs/adr/plugins.md)),
  each of which may read the plugins' directory and the console's own code and nothing else, with an environment of nothing but what Node needs; with `WORKER_IN_PROCESS`, the `api` role's hosts run the hooks and the jobs too.
  The `migrate` role applies the plugins' SQL migrations and upgrades before the new `api` starts, as the [rollout contract](#rollout-contract) has it.
  An upgrade reaches through `ctx` what a job reaches, so the role is given the environment the `api` is given, the bucket's variables above all (`S3_*`): an upgrade that reads a file of the plugin's records finds it only in the store the `api` wrote it to.
  The board's name it does not use: it leaves the workspace's name as it is.
  After an image with a new version of a plugin, look at the role's last line, `plugin upgrades applied`, for `failed: 0`, and at `console plugins`, which says of a plugin whose records are behind its code that they are, with the data versions: such a plugin is loaded all the same, and `plugin.failed` in the feed says why its upgrade stopped.
  A line `an enabled plugin will not run after this` before it names one this image does not take, with why: a version made for this console goes into the image, or the workspace is served without the plugin.
  It names every plugin that is on where `PLUGINS_DIR` was taken away, and an administrator disables one under Settings, where it stays on the list.
  What a plugin can never do, whatever it asks, is [docs/specs/plugins/security-and-limits.md](../docs/specs/plugins/security-and-limits.md), "Security model".
- **`storage:sql`.**
  A plugin that keeps a schema of its own gets one, and a login role, made by the console when an administrator enables it: the user of `DATABASE_URL` must hold `CREATEROLE` (`ALTER ROLE console CREATEROLE;` by the database's owner;
  the master user of a managed database holds it already) and own the database, as it does in the compose files, the smallest install and a managed database its master user made.
  Every role of the image reaches the database as that one user with one password, in an address that carries both before the host (`postgres://user:password@host/database`) and neither among its parameters, which the driver would take over them:
  a plugin's role is given a password each process derives from it, so that the `api`, the `worker` and `migrate` sign in as the role without taking it from one another ([ADR-0148](../docs/adr/plugins.md)).
  Without `CREATEROLE`, or with an address that carries no password or names a user or a password as a parameter, `GET /api/v1/plugins` says the capability is unavailable in this deployment, such a plugin cannot be enabled, and every other plugin runs.
  The plugin's role may use its own schema and no schema of the console's (`public`, `drizzle`, `transcript`, `feed_order`) nor another plugin's ([ADR-0133](../docs/adr/plugins.md)).
  A new database lets every role use `public` through `PUBLIC`, so when the first such plugin is provisioned the console takes from `PUBLIC` what it holds on those schemas, and says so in its log (`PUBLIC may no longer use these schemas`).
  From then on **every other role of the database uses the console's schemas only by a grant of its own**: a role made to read the console's tables is granted the schema by name, `GRANT USAGE ON SCHEMA public TO <role>;`, by the database's owner.
  Where the console's user does not own the schema `public`, it may not take that from `PUBLIC`:
  enabling such a plugin is refused, and one enabled before is listed as failed, with the statement the database's owner runs once, `GRANT USAGE, CREATE ON SCHEMA "public" TO "<the console's user>"; REVOKE ALL ON SCHEMA "public" FROM PUBLIC;`, after which the plugin is enabled again, or provisioned at the next boot.
- **The bounds.**
  `PLUGIN_MEMORY_MB_AT_MOST` (256 unless set) is what one plugin's thread may hold: the container's memory leaves room for that much per plugin installed and for its host process besides, about 50 MiB a plugin with Node 24, in the `api` and in the `worker` each.
  Bytes a plugin holds are outside that thread's heap: it is ended once it holds 256 MiB more than that much with them.
  `PLUGIN_FILE_BYTES_AT_MOST` is what one plugin's files may hold together in the bucket, unbounded unless set, set as `PROJECT_FILE_BYTES_AT_MOST` is on [a shared console](#a-shared-console).
  A plugin's pages need `PUBLIC_URL`, as signing in does, since a frame is served for the console's own origin alone.
  [`.env.example`](../.env.example) carries the three variables.
- **Who turns it on.**
  An installed plugin does nothing until an administrator enables it, on the console's settings page or with `console plugin <key> enable`, consenting to each capability its manifest asks, making or choosing its board project, naming the projects it is on and filling its settings; a new version that asks more waits, disabled, for consent again.
  Writing one is [`skills/building-a-plugin`](../skills/building-a-plugin/SKILL.md), which ends by handing the install to the deployment as a task.

## What a platform must provide

Written so that a cloud deployment is the image as containers, a managed PostgreSQL and a bucket, and nothing else:

- **Secrets at runtime**, as environment variables or mounted files; never as build arguments.
- **A managed PostgreSQL** reachable from the containers, over TLS: `DATABASE_URL` takes the driver's parameters, `?sslmode=verify-full`, with `&sslrootcert=/path/to/ca.pem` where the platform's certificate authority is its own; or, for a platform that hands a container no files, the authority's PEM as `DATABASE_CA`, which verifies the same.
  `migrate` runs once per rollout, before the new `api` and `worker` start, and migrations follow expand, then contract, across separate releases.
- **A bucket with the S3 API** for the files runs hand in and people attach, and a pair of keys that may read and write objects in it, or, where the platform hands the container credentials of its own, a role that may ([The bucket](#the-bucket)).
  Without one the bytes live in PostgreSQL, which the smallest install is fine with.
- **Outbound HTTPS** to the SkillCDN deployment (`SKILLCDN_URL`) for the packs read at one, to the identity providers people sign in through, and to the bucket's endpoint.
  The role `runner` reaches further ([Agent accounts at the console](#agent-accounts-at-the-console)).
  A console whose packs are all in `SKILLS_DIR`, whose provider is inside its network and whose files are in the database needs none of it ([the smallest install](#the-smallest-install-and-a-closed-network)).
- **Health probes** on `GET /healthz` (liveness) and `GET /readyz` (readiness), and a stop timeout above the shutdown grace period, so that `SIGTERM` lets requests in flight finish.
- **Logs from stdout**, JSON, one line per event; they never contain tokens or what an agent handed in.
- **A reverse proxy or load balancer** that terminates TLS, limits the requests of a client and the connections it keeps open, and passes streams on as they are written ([Behind a reverse proxy](#behind-a-reverse-proxy)); the image does neither of the first two.

## The smallest install, and a closed network

One machine runs the whole console: the image next to PostgreSQL, the worker inside the `api` role (`WORKER_IN_PROCESS=true`), the files in the database, and the packs read from a directory on the machine (`SKILLS_DIR`), so that nothing of it needs the internet.
[`compose.yaml`](compose.yaml) is that shape: `postgres`, `migrate` run once before the api, and `api`, with the organization's packs mounted beside the console's own.
It is for a trial, a small team on one machine, or a network that reaches nothing outside; the cloud shape is [the reference deployment](#the-reference-deployment).
[`install.sh`](install.sh) makes it ([below](#installing-with-the-script)).
By hand, what is set: `POSTGRES_PASSWORD` in the environment, and in `deploy/.env`, which git ignores, what signing in needs, `PUBLIC_URL`, a provider and `AUTH_SECRET` ([Signing in](#signing-in)), then the first administrator made with the role `admin` ([The first administrator](#the-first-administrator)),
with `CONSOLE_BIND=0.0.0.0` where other machines reach the console and a proxy in front terminates TLS, `CONSOLE_PORT` for another port of the host than 11199, `CONSOLE_IMAGE` for another image than the one built below,
`POSTGRES_IMAGE` for another image of the database than the one `compose.yaml` names by its digest, and `PACKS_PATH` and `PACKS_OWNER` for the packs' directory and the name they are served under.
Then:

```sh
docker build -f deploy/Dockerfile -t skillcdn-console .    # where the machine reaches the internet
POSTGRES_PASSWORD=... docker compose -f deploy/compose.yaml up -d
```

Nothing of the smallest install backs itself up.
What it holds is the database's volume, the settings file and the packs' directory, and a backup is three commands, run in `deploy/` while the console runs, in a shell whose files their owner alone reads:

```sh
umask 077
docker compose exec -T postgres pg_dump -U console -d console --format=custom > console-backup.dump
docker compose exec -T postgres pg_dumpall -U console --roles-only --no-role-passwords > console-backup-roles.sql
cp -p .env console-backup.env
```

The third holds every secret of the installation, and the three leave the host.
[upgrading.md](upgrading.md) says what each holds, what is lost without it, and how a backup is restored, here or on a new host.

### Installing with the script

On a host with docker and its compose plugin, from a checkout of a release:

```sh
deploy/install.sh                                   # the image of the release, pulled
deploy/install.sh --verify                          # the same, only if the release workflow built it
deploy/install.sh --build                           # or built from this checkout
deploy/install.sh --github-app                      # then: signing in, with one press at GitHub
```

It writes `deploy/.env` with a database password of its own making, readable by its owner alone, brings [`compose.yaml`](compose.yaml) up and waits until the console is ready, at `http://127.0.0.1:11199` unless `--port` and `--bind` say otherwise.
`--packs <dir>` names the directory of the organization's packs, and `--image <ref>` another image, an organization's own with its plugins say.
It takes no secret as an argument and prints none.

Docker knows the installation by a name and not by its folder: `skillcdn-console`, the project of `compose.yaml`, in every checkout alike.
Where the host has an installation of that name already, another folder's, whose database this folder's password does not open, the script stops before it pulls, writes or starts anything: compose would put this folder's containers in the place of that one's, on its database, and neither would run.
It names the folder the other one is of, and three ways on: that folder's own script; a second console, under a name and a port that are free on the host, such as `deploy/install.sh --name console-2 --port 11299`; or that one given up, with the command that deletes its containers and its database.
`restore.sh` asks the same first, and names no way to give a board up.
Where no console is found in the folder it was made in, and nothing here opens its database, it may be this folder's own, moved: the script says so and asks for the password first, and does not print how to delete it (`docker compose -p <name> down -v`, once nobody needs its board).
The password is the one compose would use, the shell's before the file's: a folder that was moved goes on where it is, and so does an installation made by hand, whose containers are this folder's own whether or not its password is told here.
Where the script writes the first settings of one made by hand, it keeps that password in them.
The name is said once: it is kept in the settings as `COMPOSE_PROJECT_NAME`, by which `docker compose` goes in that folder too, and an installation keeps the one it first ran under.
In one browser, two consoles at `127.0.0.1` share the session cookie whatever their ports are, so signing in at one signs that browser out of the other.

The image it pulls is written into the settings by its digest, the one the pull named, `CONSOLE_IMAGE=ghcr.io/skillcdn/console:<version>@sha256:...`, and `compose.yaml` names the database's image by its digest ([ADR-0249](../docs/adr/deploy.md)):
a restart or a `docker compose up` runs those two images, whatever their tags mean later, until the script is run again.
A run takes the image it is told with `--image`; else the image of the release its files are of, where the settings name none or one of `ghcr.io/skillcdn/console`; else the installation's own image as the settings name it, which it does not pull.
An image built on the host, and one no registry gives at that moment while the host has it, keeps its name.
`--verify` installs only an image the release workflow of this repository built, and stops before anything is written where that cannot be checked ([Verifying a release](#verifying-a-release)); without it, who built the image is not checked.

Nobody signs in yet at that point, and the script says so: the console is not registered at an identity provider ([Signing in](#signing-in)).
There are two ways on.

**The script registers the console at GitHub, with one press** ([ADR-0171](../docs/adr/deploy.md)).
`deploy/install.sh --github-app` serves one page on the host, `http://127.0.0.1:11196/`, which sends a browser to GitHub with the settings of a GitHub App; a person signed in there presses "Create GitHub App" once; GitHub sends the browser back with a code, which the script exchanges for the app's client id and secret.
The app has the console's origin as its homepage and `<origin>/auth/gh/callback` as its one callback, and has no webhook, no event and, but for `--org` below, no permission.
It is public where it is a person's own, since GitHub lets nobody but its owner sign in with a private app of a person's own, and private with `--org`, where the organization's members alone sign in with it; a public app lets nobody in, the console taking only whom its settings and its administrators name.
Where an administrator also lists people from outside the organization, the app is made public on its page at GitHub (Advanced, Make public), and so is a person's own that a release before 0.9.0 registered.
It writes them into `deploy/.env` with `PUBLIC_URL` (`--url`, else `http://127.0.0.1:<port>`, which is what a trial on one machine is) and `AUTH_SECRET`, brings the console up with signing in on, and makes the first administrator with the role `admin` ([The first administrator](#the-first-administrator)): whoever registered the app, unless `--admins <logins>` names others.
Nothing GitHub hands back is printed, typed or passed as an argument.
The page is served by a script the console's image carries (`skills/deploying-a-console/scripts/github-app.mjs`), run in a container of that image with port 11196 published on the loopback alone, so the host needs docker and nothing more, and the port free for the ten minutes the press is waited for.
An image named with `--image` that does not carry the script is refused, with what to do: name the image of the release, or register the app by hand.
`--org <login>` registers the app under an organization, with the one permission that reads who is a member, writes `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` and `GITHUB_ORG` too, and says where the app is then installed on the organization; an organization names no person, so `--admins` is said with it.
`--github-url <origin>` names a GitHub Enterprise Server in place of github.com, its API at `<origin>/api/v3`.
An installation that names a provider keeps it, and the app stays among its owner's GitHub Apps until it is deleted there.

**Or a person registers it** at the provider, with the callback of its origin, writes the provider's client id and secret into `deploy/.env`, where the lines wait commented out, and runs the script again with `--url <origin> --admins <their login>`: it keeps the origin, makes `AUTH_SECRET`, brings the console up with signing in on and makes them its first administrator.
At the end it says who administers, and an `ADMINS` line still in the file, which is read no more.

The console does not start on half of signing in, so the script writes none of it before a provider is there, and stops where the file holds a half.
Run again at any time, it keeps every setting and brings the console up on what it is told.
A newer release is `deploy/install.sh --update` ([ADR-0345](../docs/adr/deploy.md)): the script reads the releases from where the checkout was cloned, takes the image of the newest of the line of versions the installation runs before any file moves, checks out its tag, from a checkout of a tag or of a branch alike, and hands over to the script of those files.
A newer line it names in its last line and does not take.
`--release <version>` names the release instead: a newer one, the first of the next line once what its changelog marks `Breaking:` was done, or the one before to move back; an installation without internet puts the files of the newer bundle over its own and runs `./install.sh --offline`.
No run moves an installation back unasked: run with nothing asked from files older than the release that runs, it stops and says the two ways on, and `--update` goes to no older release than the one that runs.
Which release runs it reads from the settings, and where they name the image by no number, from the label of the console's container and of that image; where nothing says it, it stops.
It moves no files over changes or commits made on the host, which it names with the commands that carry them over, and starts no release before 0.9.0, of which nothing is promised on a later one's database.
Where the console does not start, it says that it is stopped, that nothing kept was removed, where the reason is and the two ways on.
It ends by naming the release that answers, read from the running console, which is the check that a move was made.
[upgrading.md](upgrading.md) is the whole procedure, with the backup that comes first.
A trial from nothing to a first task, with the command connected and a project made, is the skill [`trying-a-console`](../skills/trying-a-console/SKILL.md).

### An installation without internet

A closed network reaches no registry, so what goes in is carried, as one directory.
Where there is internet, from a checkout of the release:

```sh
deploy/bundle.sh                 # writes ./skillcdn-console-bundle
deploy/bundle.sh --verify        # the same, only if the release workflow built the image
```

The bundle holds the images, the console's of that release and the database's, saved together; `compose.yaml`, `install.sh`, `restore.sh`, this file, [`upgrading.md`](upgrading.md), [`moving.md`](moving.md), [`workspaces.md`](workspaces.md), `.env.example` and the license;
the command for the agents' machines, `@skillcdn/console` of the same release with everything it depends on, as a cache npm installs from;
`VERSION`, which names what was taken along, the release, the console's image with the digest it was pulled under and what verified it, and the database's image; and `SHA256SUMS`, the digest of every file.
`--platform linux/arm64` takes the images of another platform than the machine's, `--image` another console image with `--no-pull` for one this host built, `--no-command` leaves the command out, and `--verify` makes the bundle only of an image the release workflow built ([Verifying a release](#verifying-a-release)).
Nothing of an installation's own is in a bundle: no settings, no secret, no pack.
An organization's own image is taken along as any other, and the plugins built into it travel in the archive of the images, under the same digests: a bundle carries no plugin package beside the image.

`install.sh --offline` holds every file to `SHA256SUMS` before it loads anything, and installs nothing where that file is missing, a file differs, or an archive of images is there that it does not name: the digests guard a bundle against damage on the way and against a file left out, not against whoever carried it and could write both.
An image loaded from an archive answers to its name and not to a registry's digest, so the script writes the two names into the settings, `CONSOLE_IMAGE` and `POSTGRES_IMAGE`, as `VERSION` has them.
`install.sh --offline --verify` asks no registry: it takes a bundle whose `VERSION` says the image was verified when the bundle was made, and stops on any other.

Inside, on the host:

```sh
./install.sh --offline           # checks every file, loads the images, pulls nothing
```

and on each agent's machine, which has Node.js 24 as the organization installs software:

```sh
npm install -g --offline --cache <the bundle>/command @skillcdn/console@<version>
```

which installs the command with the console's skills, on whatever system the machine runs, asking no registry.
The package's tarball alone does not install there: npm asks a registry for what it depends on.

A newer release comes in the same way: the bundle of that release is carried in, its files are put over the installation's, in the directory that holds the settings, and `./install.sh --offline` is run there ([upgrading.md](upgrading.md#moving-to-a-newer-release)).

What else a closed network needs: it reaches no git host and no SkillCDN deployment either, and no picture from elsewhere, which the console fetches for the pages ([ADR-0048](../docs/adr/documents-and-files.md)), so a page that names one shows its words instead.
The packs, each a directory in the SkillCDN Format, are synchronized by any means into the directory `--packs` named, `packs/` beside the compose file unless said, which serves `<name>` under it as `/local/org/<name>` (`PACKS_OWNER` in the settings file names the organization in place of `org`);
a project names its pack on its Settings page, or `SKILLS_ADDRESS` names the organization's, and the console's own skills are at `/local/skillcdn/console` from the image.
What is synchronized into the directory is read within a minute, the time the console holds a pack's index in memory, and a directory that could not be read is asked again at the next request.
An agent reads every pack through the console, `console skills` and `console skill`, with the words a deployment would give it ([ADR-0031](../docs/adr/pack.md)); nothing of a pack leaves the machine.
Where the network holds a SkillCDN deployment of its own that serves the packs of a directory ([its deploy guide](https://github.com/skillcdn/skillcdn/blob/main/deploy/README.md)), the console is given the same directory and reads the packs as above, asking nobody;
or it reads them through that deployment, for the search by meaning a deployment may have and where the deployment lets nobody read its directory without a token:
`SKILLCDN_URL` names the deployment, `SKILLS_DIR` is set to an empty value so that a `local` address is asked there, and the token the deployment's operator made for the pack is set as the project's SkillCDN token, or the workspace's (`console project pack-token <key> --stdin`; no code connects it, since nobody signs in at such a deployment).
The console's own skills are then read there too, once the pack the image carries at `/app/packs/skillcdn/console` is copied into that directory.
Signing in needs an identity provider the network reaches: GitHub Enterprise Server inside it (`GITHUB_WEB_URL`, `GITHUB_API_URL`), or Google where the network lets it through; with neither nobody signs in, and a console for such a network is an open question of [the architecture](../docs/architecture.md#open-questions).

## The reference deployment

An organization deploys the console with an agent, through [`skills/deploying-a-console`](../skills/deploying-a-console/SKILL.md) ([ADR-0017](../docs/adr/deploy.md)):
the image as tasks on AWS (ECS with Fargate) next to a managed PostgreSQL (RDS) and a bucket (S3), which the tasks reach with their role's own credentials and no key ([ADR-0018](../docs/adr/deploy.md)), the secrets in a parameter store,
reached only through Cloudflare, whose tunnel's connector runs beside the `api` container so that nothing listens on the internet; built and rolled out by a private deployment repository of the organization's own on every push, with `migrate` as a one-off task before the services roll.
The skill asks the organization's size and shows the monthly cost before anything is made, sized from one person to a hundred; the shape held on an organization's own accounts (2026-10).
It is the reference, not the only way: every other platform deploys from this contract, and the definitions of an organization's own deployment stay in its own repository.

## Signing in

People sign in through an identity provider the organization already uses: GitHub, Google (Workspace), or both.
For GitHub, register a GitHub App (the organization's settings, Developer settings, GitHub Apps): its homepage is `PUBLIC_URL`, its callback URL `PUBLIC_URL/auth/gh/callback`, no webhook, and, for the organization to say who is in, the organization permission Members, read-only, with the app installed on the organization;
the app's client id and a client secret sign people in, and its id with a private key read the organization (`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_ORG`; in an env file the key is one line in double quotes, its line breaks written as `\n`).
Such an app is registered with one press where a script does it from a manifest ([ADR-0171](../docs/adr/deploy.md)):
`install.sh --github-app` on the smallest install ([above](#installing-with-the-script)), and the same script from the skill [`deploying-a-console`](../skills/deploying-a-console/references/access.md) elsewhere.
An OAuth app signs people in as well, without an organization to vouch for them.
Naming the organization also lets the console confirm the account an agent account signs in with ([ADR-0126](../docs/adr/agent-accounts.md)); a deployment that signs people in at GitHub and names none lets an agent account in by its login alone until its first sign-in.
No scopes are needed: the console asks only who the person is.
For Google, register an OAuth client of the web application type in a Google Cloud project, with `PUBLIC_URL/auth/google/callback` as an authorized redirect URI; the console asks for identity only (`openid email profile`).
Either way the console asks the provider who the person is, once, and keeps nothing of the credential.
Then set the provider's client id and secret, `AUTH_SECRET` (32 random characters or more) and `PUBLIC_URL`, and make the first administrator ([below](#the-first-administrator)).

Who else is in is the console's own record, kept by an administrator ([ADR-0022](../docs/adr/workspace.md)): on the People page, or with `console person`, an administrator lets a login in, and whoever signs in with that account is a person from then on;
`GOOGLE_WORKSPACE_DOMAIN` lets everyone of a Workspace in, as Google vouches for them at sign-in; `GITHUB_ORG` lets everyone of the organization in, as GitHub says at sign-in and every ten minutes after, so that those who left are out and those who returned are in, and an administrator changes neither (to keep one who left, an administrator lists their login).
An administrator takes a person out on the same page: they are refused on every request from the next one, their agents' tokens with them, and kept with everything they did; and takes them back in.
A domain or an organization taken out of the configuration takes its people with it on the next request.
The worker reads the organization; a single-container install with `WORKER_IN_PROCESS` reads it from the `api` role.
A `worker` of its own is given the whole of signing in, as the `api` is: without it, the console starts the worker with no sign-in, and it reads neither the organization nor the Workspace's directory.

A Workspace domain is read the same way once its directory is connected ([ADR-0242](../docs/adr/workspace.md)).
Until then, the console only knows who Google vouches for at sign-in, so someone suspended or deleted in the Workspace keeps their sessions.
The console tells its administrators so once, in the bell.

To connect the directory:

1. In the Google Cloud project of the console's OAuth client, turn on the **Admin SDK API** (APIs & Services, Library).
2. Make the consent screen's audience **Internal**.
   Under an External audience in testing, Google expires the grant after seven days.
3. An administrator of the console signs in and presses **Connect** on the Settings page, under Who is in.
4. On Google's page, an administrator of the Workspace, or an account with a role that reads users, grants the console the reading of the domain's users, read-only.
   The console asks for `openid email` and `https://www.googleapis.com/auth/admin.directory.user.readonly`, and reads of each user the id, the primary address and whether the account is suspended or archived, nothing else.

The grant comes back to the redirect URI already registered, `PUBLIC_URL/auth/google/callback`.
No new setting and no redeploy are needed, including for a console that already runs.
The console keeps the grant sealed with `AUTH_SECRET`, and `migrate reseal` seals it again with the rest.
The worker reads the domain's users every ten minutes, given the same signing-in settings as the `api` role, as for `GITHUB_ORG` (a single-container install with `WORKER_IN_PROCESS` reads it from the `api` role): whoever is suspended, archived or deleted is taken out, and taken back in when they are back, unless an administrator took them out.
A reading touches only the members the domain let in whose address is of the domain, by the account's id: a member an administrator's listing or the organization let in is left as they are.
A Workspace with several domains is read for the one domain the deployment names.
Where an attempt fails, the Settings page says why and what to do: the API turned off (with a link to turn it on), the permission unticked, an account that may not read users or is of another Workspace.

A reading of the organization or of the directory that cannot be read, or that lists nobody, changes nothing: nobody is taken out and nobody let back in, and the next reading does the work.
A reading takes out whoever left, the last administrator among them, which the console refuses to an administrator and never to a reading ([The first administrator](#the-first-administrator) says how one is made again); the log then warns that nobody administers the workspace any more.
When the organization or the directory cannot be read for three hours in a row, the administrators are told once, and the Settings page shows when each was last read ([ADR-0243](../docs/adr/workspace.md)); a grant taken back at Google is told at once.
**Disconnect** on the same page takes the grant back at Google.

What the browser holds is a session cookie that scripts cannot read, bound to the host over TLS (`__Host-`); the database holds its hash.
At an origin without TLS, which is for this machine alone (`http://127.0.0.1:<port>`), the cookie goes without that prefix and signing in works as anywhere, so a trial needs no certificate.
A request that changes something must come from the console's own pages: the browser names its origin, and the console compares it with `PUBLIC_URL`.

An agent, a script or a console of a person's own holds a token instead, made by that person on the console's Agents page and presented as `Authorization: Bearer`: it is that person for the board's purposes, needs no origin, expires after at most a year or never, as the person chooses within what `TOKEN_DAYS_AT_MOST` allows, and is removed on the same page, by the person or by an administrator.
An agent gets its token without anyone copying one: its command shows a short code and an address, and the person approves on the console's own pages ([ADR-0011](../docs/adr/sign-in.md)).
The database holds its hash; a token cannot make tokens; a person holds a bounded number of them.
Nothing here needs configuring.

An agent works the board through the `console` command of `@skillcdn/console`, signed in with that token ([docs/specs/cli.md](../docs/specs/cli.md)); nothing of it is configured here.
A read of a decision that waits for its answer (`GET /api/v1/decisions/<id>?wait=`) holds its request for up to 50 seconds, so a proxy's read timeout must allow it.

## The first administrator

Who administers the workspace is the database's record, kept on the People page by an administrator ([ADR-0244](../docs/adr/workspace.md)).
The first is made by whoever operates the image, with its role `admin`, run once where the database is reachable, as `migrate` is, with the same environment as `api`:

```sh
docker compose run --rm --no-deps api admin grant <login>          # the smallest install, from deploy/
docker run --rm --env-file .env skillcdn-console admin grant <login>    # the image, anywhere else
pnpm --filter @skillcdn/console-app start admin grant <login>      # a checkout, with its .env
```

`<login>` is a login at the git host, or an address at Google, as the person signs in with it.
One who has signed in is made an administrator at once; one nobody has signed in with is let in, and made an administrator at the first sign-in with that login, at the provider the login is of (an address is Google's, anything else the git host's).
A login at a provider this console signs nobody in through is refused, since whoever has it could never sign in.
`admin revoke <login>` makes an administrator a member again and takes back a grant nobody used, and refuses to take away the last administrator who has signed in, a person or an agent account, naming whoever is one and never did; `admin list` says who administers and whose grant waits.
Both refuse a login two members carry, as when one renamed at the host has not signed in since another took the name up: the People page changes that role.
Every change is told to the board, as nobody's.
It is also how an installation whose administrators all left, or lost the accounts they signed in with, gets one back.
No link to sign in with is ever printed or logged for it: a link that makes its holder an administrator is a credential, and a log is no place for one.

The role writes to the database alone: what it did is one line on the standard output; a refusal is one on the standard error, with exit code `1`; words it does not read are answered with its usage and exit code `64` ([Process contract](#process-contract)).
While nobody who is in administers the workspace, the `api` role says so at every start, with the command.

## Rotating the secret

`AUTH_SECRET` is replaced in three steps, and nothing the console sealed is lost ([ADR-0127](../docs/adr/deploy.md)).
Nobody is signed out, and no token an agent holds changes.

1. **Roll out the new secret beside the old one.**
   Set `AUTH_SECRET` to a new value of at least 32 characters, and `AUTH_SECRET_PREVIOUS` to the value `AUTH_SECRET` had, wherever `AUTH_SECRET` is set; roll every role out.
   From then on the console opens what either sealed, and seals with the new one.
   The `api` logs `a previous secret is read beside the current one` at every start while this lasts.
2. **Seal again what the old one sealed.**
   Once every replica runs with the two, run the `migrate` role with the word `reseal`, with the settings the `api` runs with:

   ```sh
   docker run --rm --env-file .env skillcdn-console migrate reseal
   ```

   On the smallest install that is `docker compose run --rm migrate migrate reseal`, in `deploy/`.
   It applies no migration.
   It ends with the line `sealed again`: `resealed` is how many values it sealed again under the new secret, `openedByPrevious` how many the old secret opened in this run, `unopened` how many neither secret opens, which it leaves as they are, and `left` how many the old secret alone still opens,
   with the same for each kind under `kinds` (the pack tokens of the workspace and of the projects, the connections of a pack that wait, the plugins' secrets and keyed secrets, the agent accounts' secrets, the secrets offered to them that still wait, and the grant the Workspace's directory is read with).
   It writes one value a statement, and only where the value still is what it read: it can be cut short anywhere and run again, and never writes over a value set while it runs.
   Run again, it answers `resealed: 0`.
   It exits `1` where `left` is not `0`, which happens only while a replica still runs on the old configuration: finish the rollout and run it again.
   Without `AUTH_SECRET_PREVIOUS` it changes nothing and exits `78`.

   Where a second line follows, `the previous secret opened no value`, and no earlier run sealed the values again, the old secret was not given as it was, whatever `left` says:
   check that `AUTH_SECRET_PREVIOUS` holds exactly the value `AUTH_SECRET` had, given in the same form the old one was (a variable where it was a variable, `AUTH_SECRET_PREVIOUS_FILE` where it was a file), and run the step again before step 3; nothing was changed.
3. **Take the old secret out.**
   When the step has answered `left: 0`, remove `AUTH_SECRET_PREVIOUS` and roll out.
   The old secret opens nothing in the database any more.

What to know beside the steps:

- **A value counted as `unopened`** was sealed under a secret the deployment no longer has, before this rotation.
  Its holder sets it again: an administrator the pack token or the plugin's secret, an agent account or its supervisor the account's.
- **While step 1 rolls out**, a new replica opens what either sealed, and one still on the old configuration does not open what a new one sealed in those minutes.
  People meet it in a sign-in, which goes through unless an old replica takes it up after a new one:

  | The sign-in is begun at | The provider's answer comes to | The workspace is asked at | What the person is told |
  |---|---|---|---|
  | an old replica | an old one | either | signed in |
  | either | a new one | a new one | signed in |
  | either | a new one | an old one | `sign_in=failed` |
  | a new one | an old one | none | `sign_in.expired` |

  The third column is of a deployment that holds [several workspaces](workspaces.md), where the front door hands the sign-in on to its workspace; one console signs the person in as the provider's answer comes, or tells them `sign_in=expired`.
  Whoever tries again may be told the same until the last old replica is gone, and from then on goes through.
  Where those minutes matter, roll out twice: first the new value as `AUTH_SECRET_PREVIOUS` under the old `AUTH_SECRET`, and once every replica has both, the two swapped.
  At every moment of the two rollouts each replica then opens what any other sealed, and every sign-in goes through, whichever replicas it meets; go on with step 2 after the second.
- **A secret that leaked** opens every copy of the database made before step 2 for good.
  Where the secret was read by someone who may also hold such a copy, make the tokens it sealed anew at their sources as well: a pack token at the SkillCDN deployment, a plugin's credential at its service, an agent account's at the service that issued it.

## The bucket

The files runs hand in and people attach to documents go to a bucket with the S3 API when one is configured, and to rows of PostgreSQL otherwise ([ADR-0016](../docs/adr/deploy.md)).
Any store that speaks the API serves: a cloud's object storage, or a self-hosted one.
Make the bucket, private, with no versioning, lifecycle rules or public access needed; make a pair of keys that may read, write and delete objects under `S3_KEY_PREFIX` and list the bucket, and nothing else, or, on a platform that hands the container credentials of its own, give the container a role that may;
and set `S3_ENDPOINT` (the store's origin), `S3_BUCKET`, and either `S3_ACCESS_KEY_ID` with `S3_SECRET_ACCESS_KEY` or `S3_CREDENTIALS=platform`.
`S3_REGION` where the store has regions and the bucket is not in `us-east-1`; `S3_KEY_PREFIX` when the bucket is shared with something else; `S3_PATH_STYLE=false` where the store wants the bucket in the host name.
The console deletes little: the long text and the pictures of an event that is sealed, an erased agent account's transcript and the files that were sent to it, and the files of a workspace that is deleted ([workspaces.md](workspaces.md)).
Where the store refuses to, an event stays unsealed, answered `503 file.store_unavailable`, and an erasure stays under way, tried again at every pass of the worker with a line in its log.
The console signs every request itself, with no SDK: with keys, they come from the environment as the database's password does and are rotated the same way;
with `S3_CREDENTIALS=platform`, it reads the credentials the platform hands the container at the endpoint the platform names, asks again before they expire, and holds nothing long-lived ([ADR-0018](../docs/adr/deploy.md)).
The credentials in hand serve while that endpoint is away, until they expire, and nothing of them is logged; credentials that cannot be read at start are a bucket that does not answer, as below, never a configuration error.
No credentials file of a platform is read.

Every file is one object under the SHA-256 of its bytes, below the prefix: the console keeps nothing it did not receive whole, and reads back nothing that is not the bytes of its hash.
At start the `api` role asks the bucket whether it is there: a bucket that does not exist, or is served from another endpoint or region, stops the process with exit code `78` and the variable at fault; one that does not answer, or refuses to say whether it exists (keys that may not list it), is logged and tried with the first file.
While the bucket is away, handing in a file and reading one back answer `503 file.store_unavailable` with `retry-after`, and the board goes on without them.

A console that kept files in PostgreSQL before it was given a bucket loses none of them: what the bucket has nothing under is read from the rows, which are never written again, and nothing is copied.
Locally, `deploy/compose.dev.yaml` runs a store with the S3 API on `127.0.0.1:7070`, where the integration tests make the bucket `console`; [`.env.example`](../.env.example) shows how to point the api at it.

## The transcript of a month that is past

An agent account's sessions leave a transcript that the console keeps for good, and deletes only with an account an administrator erased ([ADR-0086](../docs/adr/transcript-and-usage.md), [ADR-0352](../docs/adr/workspace.md)).
What neither that nor the removal of what someone outside wrote reaches is one list: [What no removal reaches](../docs/specs/rest/erasing-a-member.md#what-no-removal-reaches).
Of a month put away whose tables are no longer in the database the erasure removes the session's row alone and names the month in its answer (`monthsAway`), and whoever keeps the month removes the rest.
The removal of what someone outside the workspace wrote ([ADR-0357](../docs/adr/workspace.md)) names such months the same way: it seals what names them in every month whose tables are in the database, put away or not.
It grows with the work, and what becomes of the old part is yours: the console lays it out so that a month is moved alone, with the database's and the bucket's own tools, and keeps working while a month is away.

Through the console an event is read for thirty days after it arrived, and no longer ([ADR-0230](../docs/adr/transcript-and-usage.md)):
for a week by the account's supervisors and the account itself, then by the workspace's administrators alone, then by nobody; what is older is read in the database, by whoever keeps it.
This holds of a month that is attached as of one brought back.

Everything of a session is under the month it began in, by UTC, in the schema `transcript`, which references nothing outside itself:

| What | Where, for the month `2026-11` |
|---|---|
| The events | the partition `transcript.events_2026_11` of `transcript.events` |
| The pictures' records | the partition `transcript.files_2026_11` of `transcript.files` |
| The bytes of long texts and pictures | with a bucket, the objects under `<S3_KEY_PREFIX>transcript/2026-11/`; without one, the partition `transcript.blobs_2026_11` of `transcript.blobs` |
| The sessions themselves | rows of `transcript.sessions`, which stay |

**The console puts a month away itself.**
Every hour the `worker` (the `api` with `WORKER_IN_PROCESS`) looks for a month that ended `TRANSCRIPT_PUT_AWAY_AFTER_DAYS` ago (default `30`), whose sessions all ended as long ago, or, left open,
were last heard from as long ago ([ADR-0231](../docs/adr/transcript-and-usage.md)), and detaches its partitions, the events first, each `concurrently`, so that no read or write of the console waits behind it; it logs `months of the transcript were put away` with the months.
A detach of PostgreSQL's that was cut short is finished by the next pass.
The detached tables stay in the database, every row of them, under the names above: read them there, dump them, move them to other storage, as your procedure says.
Nothing is deleted, and the objects under the month's prefix in a bucket stay where they are, for the bucket's own tools to move, a lifecycle rule to a colder class say.
Where a class hands an object out only once it was restored, the removal of what someone outside the workspace wrote does not reach those texts while the month's tables stay in the database:
it goes on past them and names in its answer each month with how many (`textsLeft`), as it does of objects moved out of the prefix or under a key that is off.
Restore the month's objects, or put them back, and have the same removal asked for again: only then is it whole.
A detach takes the lock that an `analyze` of the three tables takes, as attaching does: one that waits past the database's lock timeout is tried again by the next pass.
`TRANSCRIPT_PUT_AWAY_AFTER_DAYS=0` turns it off, and a month is then put away by hand.

By hand, a month is ready to be put away when no session that began in it, or before it, is open:

```sql
select count(*) from transcript.sessions where ended_at is null and month <= '2026-11';
```

Then detach its partitions, and do with the tables what your procedure says: dump them, move them to other storage, keep them where they are.

```sql
alter table transcript.events detach partition transcript.events_2026_11 concurrently;
alter table transcript.files detach partition transcript.files_2026_11 concurrently;
alter table transcript.blobs detach partition transcript.blobs_2026_11 concurrently;
```

The objects under the month's prefix are moved with the bucket's own tools.
From then on the sessions of that month are still listed, and say that their events are put away.
To read a month again, bring the tables back, attach them, and put the objects back under the prefix:

```sql
alter table transcript.events attach partition transcript.events_2026_11 for values in ('2026-11');
alter table transcript.files attach partition transcript.files_2026_11 for values in ('2026-11');
alter table transcript.blobs attach partition transcript.blobs_2026_11 for values in ('2026-11');
```

A month brought back is read through the console by the rules above, so not at all once it is past thirty days, and the worker puts it away again at its next pass: to keep one attached while you work on it, `verify` say, set `TRANSCRIPT_PUT_AWAY_AFTER_DAYS=0` on the worker meanwhile.

A month that is back is checked against what never left: every session's row keeps the head of a chain over its events ([ADR-0090](../docs/adr/transcript-and-usage.md)), and the image's `verify` role reads the month against it.

```sh
docker run --rm --env-file .env skillcdn-console verify 2026-11    # or no month, for every month that is there
```

It writes a line, `transcript session does not hold`, for every session with an event changed, taken out, put in, emptied and marked as sealed, or without its digest, or with an event past the last of a session that is over, naming the session, the event and why;
then `transcript verified`, with the months, the sessions, the events, how many of them were sealed, and how many sessions do not hold (`broken`) or have no chain (`unchained`, begun before the chain was kept).
It ends with 1 where a session does not hold or a month asked for is away, with 0 otherwise, and changes nothing; it needs `DATABASE_URL` and nothing else.
A session's row keeps which of its events were sealed ([ADR-0103](../docs/adr/transcript-and-usage.md)), which is what a sealed event is held to.
The bytes of the long texts and the pictures are held by their names, which are their hashes: the bucket's own tools check an object against its name.
A month that was put away before a release that changed the transcript's tables is brought to their shape before it is attached, the columns that release added among it.
An index it lacks is built as it is attached, which reads the month once and holds up nobody.

The console makes a month's partitions itself, when a session begins in it and ahead of time from the `worker` role, so its database role creates tables in the schema `transcript`: each as a table of its own, attached as above, which waits on none of the console's reads and writes, nor on what a role that may not use the schema holds through the catalog's functions.
An `analyze` of `transcript.events`, `transcript.files` or `transcript.blobs` takes the lock attaching takes, so a month is made after it, by the worker's next pass if not by the first.
It never drops a month, and detaches one only as above.
A deployment with agent accounts is better served by a bucket than by the rows of PostgreSQL: pictures kept for good do not belong in rows.
Nothing bounds what a runner writes over time: watch the size of the schema `transcript`, and of `<S3_KEY_PREFIX>transcript/` in the bucket.

## Behind a reverse proxy

A proxy in front reuses idle connections to the console.
`HTTP_KEEP_ALIVE_SECONDS` must be longer than the proxy's own idle timeout, or the proxy now and then sends a request into a connection the console has just closed.
`HTTP_REQUEST_TIMEOUT_SECONDS` bounds how long one request may take to arrive in full.

A request can be refused before its body was read: nobody is signed in, or a file is too large.
Its connection is good for the next request all the same, the proxy's for another client too: the console first lets the rest of the body go by, unread and kept nowhere, for up to 2 seconds and 20 MiB, and answers then.
Where there is more to come, the answer says `Connection: close` and the console closes the connection behind it, so the proxy sends nothing else there.

A file handed in (`POST /api/v1/projects/<key>/runs/<id>/files`) arrives in one request of up to 10 MiB and a little more, so the proxy's limit on a request body must allow it.

**The proxy bounds how many connections one client address keeps open**, or takes an answer in whole ahead of whoever reads it, the streams below apart.
What the system holds for a connection whose client reads nothing, up to a megabyte, is in the container's memory and not the console's to bound: some hundred of them fill a small container, and each stands for up to ten minutes and a little more.
[`protect`](#how-much-of-a-process-a-workspace-may-take) bounds what the console's own process holds of such answers.

**Some answers are streams, held open for as long as someone listens** (server-sent events).
A window of the console in view holds one, on which the console names what changed ([`GET /api/v1/changes`](../docs/specs/rest/events-and-notifications.md#get-apiv1changesaway)), and a page that shows a session of an agent account as it happens holds a second; a window lets go of both half a minute after it went out of view.
An account's runner holds one for its signals.
They ask three things of the proxy:

- **It passes each on as it is written.**
  The console sends `x-accel-buffering: no` with every stream, and a proxy that does not read that header is set so by hand.
  One that holds a window's stream back costs freshness and nothing else: the pages then read what they show every half a minute.
  An agent account is not woken behind one: its runner hears a supervisor's word and the board's wakes on its stream and asks for them no other way.
- **Its idle or read timeout on an answer is longer than 25 seconds**, the longest a stream goes without a word: the console then says that it is there.
- **It speaks HTTP/2 or HTTP/3 to browsers.**
  Over HTTP/1.1 a browser opens six connections to a host at once, counted over all windows of a profile, and each stream keeps one of them for itself: measured on a bare page that holds one stream, the seventh window in view no longer loads in Chromium and WebKit, and the tenth in Firefox.
  A console reached without TLS on one's own machine is HTTP/1.1 and has this limit.

**A deployment that holds several workspaces asks one thing more: the proxy sends the `Host` the client named, unchanged** ([Several workspaces](workspaces.md)).
Many send the name of the server behind them unless they are told otherwise.

The client address and the request id are read from the proxy's headers only when the proxy's address is in `TRUSTED_PROXIES`; from anyone else, the headers are ignored and the client is the peer.
With `x-forwarded-for`, the chain is walked from the nearest proxy and the first address that is not a trusted proxy is the client.
A proxy on the same host, such as a tunnel's connector beside the container, is the loopback, which has two addresses: `TRUSTED_PROXIES=127.0.0.1,::1`, so that the header is believed whichever the proxy connects over.

Where the client is, as the proxy or CDN names it, is read the same way, from a trusted proxy alone, and only shown:
beside a person's sessions and beside a request to connect ([ADR-0240](../docs/adr/sign-in.md), [ADR-0241](../docs/adr/sign-in.md)).
Make sure the proxy overwrites each header rather than passing on what the client sent, or a client is wherever it says.
Two proxies are known by name:

- **Cloudflare, through a tunnel.**
  The tunnel's connector beside the container is the peer: `TRUSTED_PROXIES=127.0.0.1,::1` and `PROXY_HEADERS=cloudflare`.
  Cloudflare sets `cf-connecting-ip` and `cf-ipcountry` on every request; the region and the city (`cf-region`, `cf-ipcity`) come once the zone's managed transform "Add visitor location headers" is on (Rules, Transform Rules, Managed Transforms).
  Without it the country is shown alone.
  Cloudflare without a tunnel is the same with Cloudflare's published networks in `TRUSTED_PROXIES`, and the origin closed to anyone else.
- **CloudFront.**
  The load balancer behind the distribution is the peer: its networks in `TRUSTED_PROXIES`, and `PROXY_HEADERS=cloudfront`.
  The distribution forwards `CloudFront-Viewer-Address`, `CloudFront-Viewer-Country`, `CloudFront-Viewer-Country-Region-Name` and `CloudFront-Viewer-City` only where its origin request policy names them: add the four.
  The address header carries the client's port after the address and is read by its last colon.
  Trusting the load balancer trusts whatever reaches it, so it takes requests from the distribution alone: its security group admits the managed prefix list of CloudFront's origin-facing addresses (`com.amazonaws.global.cloudfront.origin-facing`) and nothing else, or a client that calls the load balancer's own name sets these headers, its address among them, itself.
  A header of the distribution's own with a secret value, required by the listener's rule, keeps out other distributions too.

Behind another proxy, name its headers one by one: `CLIENT_IP_HEADER`, `CLIENT_COUNTRY_HEADER`, `CLIENT_REGION_HEADER`, `CLIENT_CITY_HEADER`.
A country a proxy sends as `XX` or `T1` is unknown; a region or a city is read with its percent-encoding decoded where that is valid, as UTF-8 where it was sent so, and without control characters.

## A shared console

A console that outside builders, customers or several teams work on beside the organization's own work, each in projects of their own, runs the same image with a few settings chosen for it.
None is on by default: a console of one organization needs none of them.

- **Who sees whom.**
  On the Settings page, who sees whom set to the people one shares a project with (`peopleVisibility: shared_projects`): a member sees the people of their projects, the administrators and their own reporting line, and nobody else ([ADR-0035](../docs/adr/workspace.md)).
  A project of outsiders, or of a customer, is private, so that its members, its tasks and its pages are theirs alone; a project is made by an administrator, so a member learns of no project that is not theirs ([ADR-0045](../docs/adr/workspace.md)).
- **The organization's pack** is read by every member the workspace lets in ([ADR-0113](../docs/adr/pack.md)): a pack that is not for all of them is named as a project's own address, read by that project's members, and `SKILLS_ADDRESS` is left for what every member may read.
- **The client address.**
  `TRUSTED_PROXIES` names the proxy or the tunnel in front, and `CLIENT_IP_HEADER` where it writes the client's address ([Behind a reverse proxy](#behind-a-reverse-proxy)).
  Which connection requests make way for new ones ([ADR-0047](../docs/adr/sign-in.md)), the access log, the list of a person's sessions and the page of a request to connect read the address from them;
  without them every request is the proxy's own, ten connection requests are all that wait at once and anybody pushes the others' out, and every request to connect looks as if it came from the browser's own address.
  `PROXY_HEADERS` names a known proxy's headers at once, the place of an address among them.
- **What a project may hold.**
  The package's bounds hold the rows of every project ([docs/specs/rest/refusals.md](../docs/specs/rest/refusals.md), "The refusals", the `too_many` ones); the bytes of a project's files together are the one bound the deployment sets, since they are what a bucket costs: `PROJECT_FILE_BYTES_AT_MOST`, at what one project may reasonably hold, say a gibibyte (`1073741824`).
  A file over it is refused before any byte is kept, and nothing is deleted on its own.
- **The files in a bucket**, not in PostgreSQL ([The bucket](#the-bucket)): on a shared console they are many, and the database is not where they belong.
- **Tokens that end.**
  `TOKEN_DAYS_AT_MOST`, say `90`, so that a token left on a machine ends on its own; a person who is out is refused with the reason whatever tokens they hold ([ADR-0044](../docs/adr/sign-in.md)).
  `SESSION_TTL_DAYS` shorter than its default where the machines are shared.
  A command signed in as the account itself (`console login --self`, what an agent account's machine holds) is a session and not a token: `TOKEN_DAYS_AT_MOST` does not bound it, and it lasts while it is used, ending when left unused for `SESSION_TTL_DAYS`, or when the member or a supervisor ends it; a request refused because the member is out is no use of it.
- **Runs and tasks that end.**
  `RUN_ENDED_AFTER_HOURS` (default `12`) and `TASK_ARCHIVE_AFTER_DAYS` (default `30`) keep the boards of many projects from holding runs and tasks nobody comes back for; the defaults serve.
- **Requests per client**, and the connections one keeps open, are limited at the reverse proxy or the load balancer ([What a platform must provide](#what-a-platform-must-provide)), which sees every client, where the console sees its own process.
  The image limits none on its own; where a set of `WORKSPACE_LIMIT_SETS` names `protect`, each process holds a workspace, a member and an address to what the set says ([How much of a process a workspace may take](#how-much-of-a-process-a-workspace-may-take)).
- **The access log** (`ACCESS_LOG`) holds the addresses of people outside the organization: keep it only as long as the privacy policy says, or turn it off where the proxy keeps one.
- **Where people sign in from.**
  A session keeps the address and the place it signed in from and was last seen at, and what the browser said it is, its user agent and the three hints a browser sends unasked ([ADR-0290](../docs/adr/sign-in.md)),
  for as long as it lives and for `SESSION_HISTORY_DAYS` after it ended (default `90`), as a past sign-in without the hash of its token ([ADR-0256](../docs/adr/sign-in.md)), and shows them to its person alone; `SESSION_HISTORY_DAYS=0` keeps nothing of a session once it ended.
  A request to connect keeps the same of where it came from for its fifteen minutes and shows them to the person asked to approve it ([ADR-0240](../docs/adr/sign-in.md), [ADR-0241](../docs/adr/sign-in.md)).
  Say so in the privacy policy.
- **Pictures from elsewhere** are fetched by the console ([ADR-0048](../docs/adr/documents-and-files.md)), so that a page shows no reader's address to an origin outside; nothing to set, but outbound HTTPS to public addresses must be open where the pictures are wanted, and closed, a page shows the picture's words instead.

## What a workspace may hold

A deployment may bound what a workspace holds as a whole, beside the bounds the package holds every console to ([ADR-0365](../docs/adr/workspaces.md)).
It is optional: unset, nothing is bounded that was not before.

`WORKSPACE_LIMIT_SETS` is a JSON object of named sets, each an object of bounds:

```json
{
  "default": { "people": 25, "agentAccounts": 10 },
  "small": { "people": 5, "agentAccounts": 2, "storedBytes": 1073741824, "plugins": 2 },
  "large": { "people": 200, "storedBytes": 107374182400 }
}
```

- **The names** are the deployment's own: lowercase letters, digits and hyphens, a letter first, forty characters and fifty sets at most.
  The console knows one, `default`: it holds for a console over its one database, and for a workspace that names no set.
  No other name means anything to the console but the numbers under it, and a set is whole: what `default` says is not laid under another set.
- **The bounds** a set may say are whole numbers from 0, and a bound left out is none:
  `people`, the people who are in; `agentAccounts`, the agent accounts that are in; `storedBytes`, the bytes of the files the workspace keeps; `plugins`, the plugins that are on.
  A file is counted by its size, and the same bytes in two files twice: handed in by a run, put in a comment or on a decision, attached to a page, sent to an agent account with a message, a picture of a session's transcript, on a plugin's record or uploaded for one.
  Not counted are words, a transcript's among them, a project's mark and a member's picture; and a plugin's files are held to `PLUGIN_FILE_BYTES_AT_MOST` beside it.
  A set may also narrow a bound the package publishes, by its name among the console's quotas (`projectsPerWorkspace`, `tasksPerProject` and the others), and `fileBytesPerProject`, which then stands in place of `PROJECT_FILE_BYTES_AT_MOST`.
  It never widens one: a number above the package's own stops the process at boot, as does a name that is no bound, with the set and the rule and never a value.
- **At a bound** only the request that would add one more is refused, `409` with a code that says which ([the refusals](../docs/specs/rest/refusals.md)): a new member's sign-in, taking someone back in, a new agent account, a file, a plugin turned on.
  A sign-in refused so is logged as `a sign-in was refused: the workspace holds as many members as it may`, and tells the one who signs in that the workspace is full.
  Nothing that exists is taken away where a bound is narrowed under what a workspace holds, and no read, export or removal is ever refused by one.
  Where an organization at the git host is read for who is in, a member it takes back in is taken back whatever the bound: the reading repeats what the organization says.
- **At four fifths** of a bound the workspace's administrators are told, once each time it is crossed, and again only after it fell back under.
  The `worker` counts every five minutes, so the word comes within that; the package's own bound on projects is counted the same on every console.
  An administrator reads what the workspace holds against what it may on its Settings page, with `console workspace usage` and at `GET /api/v1/workspace/usage`.
- **What is counted** is counted in the workspace's own database by the request that would add.
  The bytes are counted for each file handed in, together with what the process is writing at that moment, so that one process never passes the bound, however much is sent at once.
  Several may pass it by what the others are writing at that very moment, a file or a form of 10 MB at most for each request they are answering, and by nothing they wrote before.
  A plugin is counted before it is turned on and under no lock: two administrators turning one on at the same moment may pass the bound by one.

## How much of a process a workspace may take

A set of `WORKSPACE_LIMIT_SETS` may also say how much of one `api` process a workspace takes in a minute, under `protect` ([ADR-0366](../docs/adr/workspaces.md)), so that what one workspace, one member or one stranger has the process do and hold does not keep the others waiting.
What the system holds beside the process, for connections whose clients read nothing, is the proxy's to bound ([Behind a reverse proxy](#behind-a-reverse-proxy)).
It is optional: a set that says no `protect` counts nothing, and a console with no sets counts as it did before, which is not at all.

```json
{
  "default": {
    "people": 25,
    "protect": {
      "pointsPerMinute": 6000,
      "burst": 6000,
      "atOnce": 60,
      "busyMsPerMinute": 120000,
      "member": { "pointsPerMinute": 2000, "atOnce": 30, "busyMsPerMinute": 40000 }
    }
  }
}
```

- **The figures**, each a whole number from 2, hold for the workspace as a whole:
  `pointsPerMinute`, what its requests cost together, a read 1, a write 5 and the few routes that cost a process far more 20 (a file handed in, whichever way, a plugin's records read out, everything of one kind at once); `burst`, how many points may come at once after a pause, a minute's where it is left out;
  `atOnce`, the requests in flight at the same moment, each until the last byte of its answer was taken or its connection is gone; `busyMsPerMinute`, the milliseconds its answers take together, waiting for the database among them, and not waiting for a file that is on its way over a slow line.
- **Each member** of the workspace, a person or an agent account, is held to figures of their own beside the workspace's, under `member`: the same names, from 1, or half of the workspace's where nothing is said.
  It is one share, by however many sessions and tokens: a person's pages, their command and every agent that works with a token of theirs are that person, and an agent account's runner and its agent are that account.
  A share for each session and token would be as many shares as somebody makes tokens, and three of them would be the whole workspace.
  Each figure is less than the workspace's, or the process stops at boot: a member given as much as the whole workspace is one that takes it.
  What a member takes beyond their figures while their requests are on their way is their own debt, and the workspace's to half of what lies between the two: the other half is the other members', whatever that one does and from however many addresses.
  It holds against one member and not against several together: by the figures above two who each have all in flight that they may, or three who each spend all their points or their time, are the workspace, and by halves two are.
- **Whoever presents nothing the console knows** is held to a member's figures by the address they ask from, and so is everybody at what is asked before sign-in: the start and the return of a sign-in, a front door's ticket, a connection begun or claimed, and a setup's or an invitation's code.
  Nothing of that is counted against the workspace, so a stranger takes nothing from its members.
  Nor is a request in which the console looked for no member, a file of the pages or a path with nothing behind it: it is counted by whose secret it brings, and what a member who was let go still holds takes nothing from those who are in.
  A session or a token is known as a member's for a day after its last request, wherever it asks from; one that is nobody's, taken back or ended, is counted apart from the rest of its address.
  So whoever is wild at an address holds back only who is new there, a first sign-in among them, and nobody at another address; requests from very many addresses at once are the proxy's to hold.
  The address is the client's as [Behind a reverse proxy](#behind-a-reverse-proxy) decides it: behind a proxy that `TRUSTED_PROXIES` does not name, everybody is that proxy, and shares its figures.
  An IPv6 address is counted by its network of 64 bits, which is what one client is handed.
- **A request over a figure** is refused before anything is done for it, `429` with `request.limited` and `retry-after`, the seconds until one like it is let in; the command says them, and a runner asks nothing sooner.
  The probes are never counted; a file of the pages and a read that waits for an answer cost their points and are not counted in flight; a stream that stays open is, until it begins, and is held by the bound on streams from then on.
  The refusals of a minute are one line of the log with their number, `requests were refused: more than the workspace's limits let through`, which names no member and no address, and none of them is in the access log.
  What a flood left unsaid is said a minute after the line before it, with the workspace's next request of any kind, or the next probe of a console over one database.
- **What is on its way holds memory.**
  An answer is held in the process until whoever asked has taken it, or what stands in front of the process for them.
  So a member who asks for files and reads none of them holds `atOnce` files, of 10 MB each at most, and one more for each of their tokens the process had not seen yet; the members of a workspace hold its own `atOnce` together.
  Each takes some 15 MB of the container's memory, with what the system holds of it: by the figures above 450 MB for one member who does so and 900 MB for a whole workspace.
  Where a container has less beside what it runs in, `atOnce` is the figure to narrow.
  An answer nobody reads is ended with its connection after ten minutes, on every console, whether a set says `protect` or not.
  One that is read at three kilobytes a second or more never is.
  A file of the pages is held once however many are being sent it, and is not counted in flight, since a page opens with dozens at once; ten times `atOnce` of them may be on their way to a member, or to an address.
  What the system took of one stands in its own memory, which is the container's too, up to a megabyte a connection, and a file it took whole is on its way no more: some hundred connections of one address that read nothing fill a container of 512 MB.
  How many connections one address keeps is the proxy's to bound.
  A proxy that takes an answer in before its client does holds it in the process's place: the process is free at once, and how many unread ones there are, and for how long, is then the proxy's to bound too.
- **With several workspaces** ([Several workspaces](workspaces.md)) each is counted by itself, by the set its row names.
  The front door is no workspace's: whoever signs in there is counted by address, by the set `default`.
- **It counts in each process**, in its memory: behind several replicas a bound is that many times looser, and a process started again begins from nothing.
  Set the figures for one process.
  The [`runner`](#agent-accounts-at-the-console) role is a process of its own here: what the agent accounts it runs ask of the console is counted in it by the same figures, each account a member.
- **Choosing them.**
  Count who may be at work at the same moment: figures that are met in ordinary work are felt as a page that does not open.
  - A person with the pages open costs the workspace some forty points a minute on a busy board: a list read again as it changes, eight reads or so for a page opened, a write now and then.
    The dozens of files of a page are counted by that person alone, and come in a moment: a member's `burst` under a few hundred is felt at once, and so is an `atOnce` under five.
  - An agent account at work costs far more: its runner hands in what a session does once a second at most, and each time is a write, 300 points a minute; with its heartbeat and what the agent itself asks, 350.
    An agent that a person runs with a token of theirs costs what it asks, and that is the person's share, however many they run.
  - So `pointsPerMinute` is 350 for each agent account that may be at work without a pause, and 40 for each person beside them.
    The figures above hold twenty people and sixteen such agents: with thirty, four in ten of what the agents ask is refused, and asked again when the console said, so that what they do is shown later than it is done.
  - An address nobody is known at yet has a member's figures too, and an office is one address.
    A command that waits there for its person's approval asks twenty times a minute, a point each, and began with a write; a sign-in is two points, and the dozens of files of a first page come with it.
    The figures above hold some fifty who connect or sign in within the same minute; with a `member` of 700, some fifteen.
  The numbers above are an example and no advice; begin wide, read the log's line, and narrow.

## Several workspaces

One deployment may hold several workspaces, each a console of its own with its own people, board and files, where an operator serves more than one organization from one installation.
It is optional, and off unless `CONTROL_DATABASE_URL` is set in place of `DATABASE_URL`: [workspaces.md](workspaces.md) says how it is set up, what keeps them apart, and how each is made, bounded, suspended, closed, copied out and deleted.

## Agent accounts at the console

An agent account's runner is on a machine that somebody keeps, or it is the console's own: the role `runner` runs the accounts whose settings say `runs: hosted` ([ADR-0380](../docs/adr/runner-service.md); [docs/specs/runner/at-the-console.md](../docs/specs/runner/at-the-console.md)).
It is for a product that works at its provider's cloud: the console hands it its messages, and no work of an agent runs here.
A deployment that does not start the role runs no account itself, and its pages do not offer it.
The name of the role is kept from release to release; what it does stands outside what 0.9 promises ([stability](../docs/specs/stability.md)).

- **One container.**
  It takes the settings of the `api`: the database, or the control database and with it every workspace, `PUBLIC_URL`, `AUTH_SECRET` and at least one provider to sign in through, without which it ends with `78`.
  It listens at no port, and a probe asks nothing of it.
- **One works at a time**, by a lock in the database: a second waits until the first is gone, so that a rollout may start the new one before the old one ends.
  One whose connection to the database is lost lets go of every account and asks for the lock again.
- **A volume of its own**, named by `RUNNER_DATA_DIR`, that the image's user may write to and no other container mounts.
  It holds the products' commands, several hundred megabytes each, and for as long as a call lasts the folder the call works in, with that account's sign-in to its product in it, open to the image's user alone.
  So it is kept as the database is, and copied nowhere; nothing in it needs a backup, and an empty one is filled again.
- **The products' commands are not in the image.**
  Each is its maker's, under its maker's terms.
  The role fetches the one version its driver was tried with from `RUNNER_REGISTRY_URL` as the first account needs it, runs nothing of the package's own at its install, and refuses a file whose digest is not the one written in the image.
  Without a way there, the files may be put on the volume beforehand by whoever keeps it, unpacked as `products/<name>-<version>/`.
- **The products' sign-ins** are the people's own: whoever supervises an account links one for it on its page, and it is kept sealed under `AUTH_SECRET`, for that account alone.
  Whether an installation may hold a person's sign-in to a product, a subscription of their own among it, is for whoever operates it to read in that product's terms.
- **Outbound HTTPS** to the registry, to the providers of the products (OpenAI's and Anthropic's hosts), and to Slack and Discord where an account listens there.
- **Memory**: the role itself is of the size of an `api`; each call of a product is a process of a few hundred megabytes, `RUNNER_CALLS_AT_ONCE` of them at the most.
  Beside them as many of the products' commands may wait for a person who signs in, fifteen minutes each at the most, of 60 to 100 MB as they were measured.
  One of Codex lasts as long as the turn, one of Claude Code as long as it takes to hand a message over.
- **In a deployment of several workspaces** the one role serves them all, each workspace's accounts over its own database and under its own secret.
  A workspace in use has its accounts running; a quiet one is looked at every five minutes, and keeps only those something waits for.
  It holds up to four connections at the database of a workspace whose accounts run, whatever `WORKSPACE_POOL_MAX` says, and has accounts of `WORKSPACES_AWAKE_AT_MOST` workspaces running at once at the most ([Several workspaces](workspaces.md) adds them up).
- **No plugin** runs in it: it reads no `PLUGINS_DIR`, though the image may set one, and starts none of their hosts.

It logs `runner running: the accounts at the console` at its start, or `runner running over the workspaces`, and `an account runs at the console` for each, by the account's id.
Why one does not run is on its page, and in the log where it is the operator's to mend.

## Process contract

- Exit codes: `64` for a usage error (no role, an unknown one, or a word a role does not read), `78` for invalid configuration, `70` for a failure the process could not recover from, and `1` where `verify` found a transcript that does not hold, `migrate reseal` left a value under the secret before, or `admin` refused a grant or a revoke ([The first administrator](#the-first-administrator)).
  `admin workspace` ends with `1` too, where it refused what was asked, left something of it undone, or found something that does not hold ([Several workspaces](workspaces.md)).
- Over a control database the codes mean the same, role by role:
  - `migrate` ends with `1` where it left a workspace behind, one whose migrations' lock another run held for five minutes among them, and every other workspace is migrated.
    It ends with `70`, and no workspace is migrated, where the control database does not answer or its own migrations' lock is not got; with `78` where that database's user is a superuser; and with `0`, nothing written, where a later image rolled the deployment out.
  - `migrate reseal --workspace` ends with `1` where a value is left under the secret before, and `verify --workspace` where the transcript does not hold: each logs what it found.
    Both end with `1` as well where they refuse the workspace named, which is one line on the standard error and none of those in the log.
    Where the control database or the workspace's own does not answer, both end with `70`: a server that was away is never told as a transcript that does not hold.
  - `admin` ends with `1` where the control database does not answer or is behind the image's schema, as one console's does over its database; `admin workspace rotate <slug> --forget` with `70` where the workspace's own does not answer.
  - `api` ends with `78` where `PUBLIC_URL` names an address in numbers.
    A control database that does not answer, or is behind the image's schema, ends it neither at its start nor later: it listens and answers the probes, and is ready once it has read which workspaces there are.
  - `worker` ends with `70` where, at its start, the control database does not answer or is behind the image's schema: start it again once `migrate` has run.
    Once it runs it stays, and goes on with the workspaces it read while the control database is away.
- `GET /healthz` is liveness.
  `GET /readyz` is readiness: the database reachable, the schema at least at the version this build ships, the workspace found, and not shutting down.
- `SIGTERM` or `SIGINT`: readiness fails, the listener stops accepting, requests in flight finish, each connection closes once nothing is under way on it, and the process exits within `SHUTDOWN_GRACE_SECONDS`; what is still open then is cut off, and the process has ended less than a second later.
  An answer is under way until its last byte was sent, however slowly it is read; its connection is then ended and waited for until the client hangs up, half a minute at the most, which a proxy in front does at once.
  The grace counts from the signal, for a process that was still starting too.
  A `worker`, or an `api` that does its work, begins no other sweep, over one database or over many: it ends the one each job is in, and what is left is the next process's.
  A `runner` lets go of the accounts it runs, and has a product's command that is at a call end; the next process goes on with them.
  What is cut off is every connection, a sweep's and a plugin's to the database too, one that is silent among them: the session there is ended with it, so that a statement that waits for a lock, a long migration's say, is not left waiting, and a transaction under way is undone.
  That is said by the warning `grace period over: what is still under way is cut off`, and the process ends with `0` all the same.
  Both are listened for by an `api`, a `worker` and a `runner` before anything of the console is loaded: a signal that comes while the role still starts ends it once it has started, with `0`.
  Before that, while Node.js itself starts, nothing in the image listens: an init process in front of it, `init: true` in the compose file, has a signal of then end the process at once.
  A `worker` started before its database answers stays: it logs `the workspace could not be found at start`, and each of its jobs tries again at its next pass.
- `migrate` waits while another run holds the migrations' lock, up to five minutes each time it asks: for the console's own, and for the plugins'.
  It logs `waiting for the migrations' lock` with the session that holds it (`holder`), and where it does not get it ends with `70` and says so.
- The lines the roles log at start are stable, so that a deployment's check may look for them:
  `migrate` logs `migrations applied`, then `indexes built`, which names the indexes it built beside the running console (`built`, none once they are there) and counts those it could not (`failed`), as an error where there is one, with what the database said of each (`left`),
  the run going through and the next one building them ([ADR-0285](../docs/adr/deploy.md)), and with plugins in the image ends with `plugin upgrades applied`, which says how many steps ran (`steps`) and how many plugins are left behind their code (`failed`,
  their keys in `behind`), as an error where there is one; `migrate reseal` logs `sealed again`, and after it `the previous secret opened no value` where that secret opened none and some values open with neither ([Rotating the secret](#rotating-the-secret));
  `api` logs `serving the UI` (with a UI), `files go to the bucket` (with a bucket) and `api listening`, whose `signIn` lists the providers set.
  Over a control database, `migrate` logs `control migrations applied`, then `the control database is closed to every role but its own`, or as a warning what its owner runs where it is not;
  then `workspace migrated` or, as an error, `workspace left behind` for each workspace (`slug`); and at its end `workspaces migrated` or, as an error, `workspaces left behind`, each with the schema it brings them to (`target`), how many it brought there (`migrated`) and those it could not (`behind`).
  An image older than the one that rolled out last logs, in place of all that follows the control database's lines, the one warning `the deployment's workspaces are at a later image's schema: this image migrates none of them and writes nothing`.
  One that began before that rollout logs, for a workspace the later image reached first, the warning `workspace at a later image's schema: this image migrated nothing of it and writes nothing` in place of `workspace migrated`, and counts it neither as migrated nor as left behind.
  `migrate reseal --workspace` logs `sealed again` and `verify --workspace` logs `transcript verified`, each with the workspace's `slug`; `worker` logs `worker running over the workspaces`;
  `api` logs `api listening for the workspaces of the deployment`, whose `worker` says whether it does the worker's work too, and then the `worker`'s line where it does.

## Verifying a release

The image of every release after 0.6.7 carries an attestation:
a statement that the release workflow of this repository built the image of that digest, signed through Sigstore with the short-lived identity GitHub Actions gives the job that attests, and with no key of anybody's ([ADR-0249](../docs/adr/deploy.md)).
It is kept with the repository and beside the image in the registry, and anyone can check it:

```sh
# with gh, signed in to any account (gh auth login)
gh attestation verify oci://ghcr.io/skillcdn/console:<version> --repo skillcdn/console

# with cosign 3 or newer, and no account
cosign verify-attestation --type slsaprovenance1 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity https://github.com/skillcdn/console/.github/workflows/release.yml@refs/heads/main \
  ghcr.io/skillcdn/console:<version>
```

Each finds the digest the tag means and checks the attestation of that digest.
The gh line as written takes any workflow of this repository as the signer; `--cert-identity` with the address of the cosign line holds it to `release.yml` on `main`, which is what the cosign line asks for.
The attestation names the workflow, the ref and the run that built the image.
Where a machine has neither tool, `https://api.github.com/repos/skillcdn/console/attestations/sha256:<digest>` answers anyone with the attestation of a digest.

`install.sh --verify` and `bundle.sh --verify` make this check on the digest they pulled, before anything is written or started, and stop with nothing installed where it fails: with `gh` where it is installed and signed in, asking for `release.yml` on `main`, and with `cosign` otherwise.
A host with neither is told so, and without the flag the scripts need neither.
The flag is of one run: a later run without it pulls again and checks nothing, so an installation that is held to the check is always run with it.
The images of the releases up to 0.6.7 were published without an attestation and fail the check, and so does an image of your own.
An organization's image with its plugins or its pages is built from the image of a release ([Plugins in the image](#plugins-in-the-image)): check that one first, and name it in the build by the digest that was checked, `ghcr.io/skillcdn/console:<version>@sha256:...`.
The check is of the console's image alone; the database's image is another project's, and `compose.yaml` names it by its digest.

The package carries a provenance attestation of the same kind, made by the registry's trusted publishing ([ADR-0007](../docs/adr/repository.md)): the page of a version on the registry shows the commit and the run it was built from, and `npm audit signatures` checks it for what a project installed.

## Rollout contract

1. Build the image from the commit, and run its `migrate` role once against the database, before anything else of the new version starts.
   Where it ends with anything but `0`, start nothing of the new version: read why, and run it again, which goes on from where it stopped.
   Migrations only add (expand); what the previous version reads is removed in a later release (contract), so the old `api` and `worker` keep working while the new ones roll out.
   From 0.9.0 on every new migration is held to it before it is released ([ADR-0344](../docs/adr/deploy.md), [what a migration may do](../apps/console/README.md#working-on-the-schema)): within a line of versions it only adds, and what goes waits for the first release of the next line, so an installation runs any release of its own line, and any of the line before, on the database as it is.
   After the migrations it builds, concurrently, the indexes made beside a running console, which hold no write of the board: the first time, about a second for a million events on a development machine.
2. Start the new `api` replicas; the platform sends traffic once `GET /readyz` answers `200`, which it does only with the schema of this build applied and the workspace found.
3. Stop the old replicas with `SIGTERM` and a stop timeout above `SHUTDOWN_GRACE_SECONDS`: readiness fails at once, requests in flight finish, the streams end (the pages open them again on the new replicas, a few seconds later and each after a wait of its own, and are told first what changed meanwhile), and the process exits `0`.
4. Replace the `worker` the same way; a sweep it was in the middle of is the next one's work.
   Replace the `runner`, where there is one, likewise: the new one waits until the old one ended, and what an agent was in the middle of goes on.
   The `worker` (the `api` with `WORKER_IN_PROCESS`) is also what wakes an agent account for the board, writes its briefings and notes a runner that is no longer heard from: a deployment with agent accounts runs one.

From 0.9.0 a command and a console go together where their lines of versions are the same or next to each other: a console of 0.10 takes the commands of 0.9, 0.10 and 0.11, each from the floor it names, and a command works with a console a line behind and a line ahead ([versions](../docs/specs/versions.md#the-line-and-the-floors)).
So a rollout stops nothing: the console moves first, the agent accounts' commands follow by themselves, and a person's command once it has told them of a newer one ([versions](../docs/specs/versions.md#a-deployment)).
A move to the first release of the next line asks four things more, the changelog's `Breaking:` entries read first and each plugin published for the new line before the image is built with it among them: [versions](../docs/specs/versions.md#to-the-next-line) gives them in their order.
Where one machine's command serves several consoles, the consoles move first and the command after them.
The move from 0.8 to 0.9 is the last within 0.x that is made in one sitting, as the one to 1.0 will be again: a console of 0.9 takes no command of 0.8 and leaves off every plugin published for 0.8 ([versions](../docs/specs/versions.md#from-08-to-09)).

Going back to the image before is promised from 0.9.0 on: an installation runs any release of its line, and any of the line before, on the database as it now is, and what the later release wrote that the earlier does not know is left as it is ([upgrading.md](upgrading.md#moving-back)).
CI moves an installation up to the image of every change, and back again where the release before is 0.9.0 or later ([Testing a move between releases](releasing.md#testing-a-move-between-releases)).
To a release before 0.9.0 nothing is promised: roll forward, or restore the backup taken before the move and take the files of that release after it ([upgrading.md](upgrading.md#moving-back)).
Under such a release each desk's `runner.json` says again how its account runs, its driver and its wake sources among it: whoever took those keys out of it since writes them back by hand ([an agent account's settings](../docs/specs/runner/settings.md)).
A console that goes back within its line, or to the line before, needs no command moved: it takes the commands of the line after its own as it takes those of the line before.
A hand is asked for where a console goes back past the floor a newer command names, a release having raised it, and where one goes back to a release before 0.9.0: that command refuses the console as too old, and an agent account's runner installs a newer command by itself and never an older one.
So no agent account's runner works with that console until the command on its machine is put back by hand, `npm install -g @skillcdn/console@<the version gone back to>` or as it was installed; a runner its service keeps then starts again on it by itself.
Where the account's settings name a driver or a wake source the older command does not have, its runner says so and runs with those it last read on that machine that it can run with; with none there it starts nothing, and says what is wrong ([an agent account's settings](../docs/specs/runner/settings.md#how-a-runner-takes-them)).
So that name is put right at the console as the command goes back, by a supervisor on the account's page or with `console agent settings <handle> --set wake=console`, and said again going forward; no file of the machine is edited for it.
What the newer runner kept under the desk's `work/` needs nothing done: the older command reads what it knows of it and never opens the file of a source it does not have, which the newer one reads again going forward.
In the file of a source it has, it lets go of the names it does not know at its next writing: going forward, that source then reads nothing of what was written while no runner listened.
Such a move back thus costs each machine a command put back by hand, and each such account a change of its settings: where the fault can be mended in a release after it, roll forward.
The plugins follow the console's line both ways: a console leaves off a plugin whose `console` range does not admit its version, so one gone back a line runs with the plugins published for that line, and a plugin goes forward before the console does: publish it for the new line first, then build the image with both.

The definitions of a particular deployment (accounts, networks, hostnames, sizes) are not in this repository and must not be added to it.

## Gotchas

The gotchas learned in `deploy/` and `.github/` are in [`AGENTS.md`](AGENTS.md).
