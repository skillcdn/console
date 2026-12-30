# Decisions: deploy

The one image and its roles, the database with its sessions and its indexes, the bucket, rotating the deployment's secret, the reference deployment, and how a release reaches a host: its image, the smallest install, a bundle, and the check of who built it;
then what a release waits for before it is published, and how an installation is moved between releases, tested to keep what it holds, backed up and restored.
How the package is published and versioned is in [repository.md](repository.md), how the first administrator is made in [workspace.md](workspace.md), and what a plugin's role may do in the database in [plugins.md](plugins.md).
The order the database's feeds are read in is in [live-pages.md](live-pages.md).
How these pages are kept is in [README.md](README.md).

## ADR-0002: One image, PostgreSQL and a store of files, code tied to no cloud, and the main repository's toolchain

`apps/console` is the one deployable, built into one container image whose command selects the role; `migrate` is a role of its own, run before a version rolls out, and `api` can carry the worker's work for an install of one container.
PostgreSQL is the only stateful dependency: whatever else must persist is a file behind the blob-store port, kept in rows, so that the smallest install has one dependency, or in a bucket with the S3 API where one is named.
A console has one database; a deployment of several workspaces has one for each and one that names them, at one server ([ADR-0363](workspaces.md)).
The code is tied to no cloud: configuration comes from the environment, and what is one cloud's own stands only in the configuration and behind a port that also has a self-hostable implementation; a deployment's own definitions stay outside the repository.
The toolchain, the conventions and the default stack are the main repository's, revisited only for a need it does not have.
Why: the console runs on a developer's machine and on a cloud alike, so one artifact is built and scanned; its builders, mostly agents across many sessions, already know the main repository's conventions.
Rejected: separate `api` and `worker` apps, two artifacts; a serverless shape, which ties the code to one cloud's model; a stack chosen afresh, a second set of conventions for the same people and agents.
Spec: [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles", "Deployment" and "Stack".

## ADR-0285: An index on a table the board writes is built by `migrate`, concurrently, after the migrations

An index on a table the board writes all the time is built beside the running console and not by a migration: it is listed with its statements in `BUILT_INDEXES`, outside the schema and its migrations, and `migrate` builds it concurrently after the migrations, in no transaction, still holding the migrations' lock.
On a partitioned table, the transcript's events, it is built a partition at a time and each then made a part of the table's (`BUILT_PARTITIONED_INDEXES`), since PostgreSQL builds none concurrently on the whole; a partition made since has its own from the table.
Making it a part waits two seconds at the most for whoever is at the partition, since all who come after stand behind it, and is tried again.
A build that fails is said in the log and does not fail the run; the next run builds what is missing or was left not valid.
A run of the migrations that finds their lock held tries again and never waits for it in a statement.
Why: a migration runs in one transaction, and an index built there holds the table shared for the length of the build, so every write of the board waits; a statement that waits for the lock holds a snapshot a concurrent build waits for, which ends the build as a deadlock.
Rejected: building it in the `api` or the `worker` as they start, where several processes would build at once and a build outlasts a process that is shut down; a migration marked to run outside the transaction, which the migrator does not know; failing `migrate` where a build fails, which stops a deployment for a faster read;
`if not exists` in place of looking first, which takes another relation of the index's name for the index and says nothing.
Spec: [deploy/README.md](../../deploy/README.md), "Process contract" and "Rollout contract"; [apps/console/README.md](../../apps/console/README.md), "Working on the schema".

## ADR-0277, ADR-0280: The console's sessions run without JIT compilation, asked for as they begin

Every session of the console's pools, its own and a plugin's role's alike, asks the database for no JIT compilation as it begins, by a startup parameter (`SESSION_OPTIONS`); the connections of `migrate` and of the listener for notifications do not ask.
The settings of a session are said in `DATABASE_URL`, whose `options` parameter is sent in place of the console's, and never in `PGOPTIONS`.
A pooler before the database has to let the parameter through or ignore it.
Why: a query is compiled by its estimated cost, and one that asks of each row whether its reader may still see it is estimated by its rows, so a member with a long record pays for compiling at every page; the console's queries are pages, bounded counts and lookups by key, none the long scan that compiling pays back.
Rejected: a higher threshold of cost for the console's sessions, which some member's rows pass at any value; turning it off for the database in a migration, which needs the database's ownership and changes every role that connects; a `SET` after each connection, a round trip each time, which a pooler that shares sessions carries over to another client;
reading `PGOPTIONS` as well, two places for the settings of a session; a variable of the environment for it, where the address already carries a session's settings; making these queries alone cheaper to estimate, where one written later meets the same.
Spec: [deploy/README.md](../../deploy/README.md), "Environment contract".

## ADR-0016: The bucket is reached through the S3 API with the console's own signing, and the rows stay readable

The second implementation of the blob-store port speaks the S3 API as a protocol: plain HTTPS requests that the console signs itself, with no SDK and nothing that names a cloud.
A file is one object under the hash of its bytes: the hash travels with the request, and what is read back is checked against the hash it was asked by.
With a bucket configured, files go to the bucket, and a hash the bucket has nothing under is read from the rows of PostgreSQL, which are not written again.
A bucket that is wrong stops the start as a configuration error; one that is away does not, and a file is then refused as unavailable.
Why: every cloud and every self-hosted store offers the S3 API and checks a request the same way, while a cloud's SDK brings that cloud's way of finding credentials and a large dependency for four kinds of request; an installation that moves to a bucket loses nothing and copies nothing.
Rejected: a cloud's SDK; copying the rows into the bucket when one is configured, a copy nobody asked for where the rows read fine.
Open: a sweep of files nothing refers to, in the rows as in the bucket.
Spec: [deploy/README.md](../../deploy/README.md), "The bucket"; [runtime.md](../architecture/runtime.md), "Data and storage".

## ADR-0018: The bucket's credentials come through a port: keys, or what the platform hands the container

The store asks a `CredentialsSource` for the credentials of every request and keeps none.
One implementation is the pair of keys from configuration; the other reads the credentials the platform hands the container at an endpoint of its own, speaking that endpoint's protocol itself, with no SDK.
Which one is said by a setting (`S3_CREDENTIALS`): a console on keys never reads the platform's variables, and one on the platform's credentials refuses keys beside them.
The reference deployment runs on the platform's credentials, so no user and no key exist for its files (ADR-0017).
Why: the pair of keys is the one long-lived credential of a deployment whose other secrets sit in the platform's secret store, and an operator whose rule is no long-lived keys cannot run on it; the keys every store with the S3 API takes are the port's self-hostable implementation (ADR-0002).
Rejected: the SDK's chain of credential providers, the SDK of ADR-0016 for one provider; a virtual machine's metadata service, since the console runs as containers; detecting the platform from its variables, since a console on keys must not change where its credentials come from because the platform set one.
Spec: [deploy/README.md](../../deploy/README.md), "Environment contract" and "The bucket".

## ADR-0127: The deployment's secret is rotated with the one before read beside it, and a step that seals again

Everything the console seals is keyed from the deployment's secret, through one sealer and opener (`createSecrets`).
A second setting names the secret the deployment had before: opening tries the current secret and then that one, and sealing uses the current one alone.
A step of the `migrate` role with a word of its own, run by hand after the rollout and never with the migrations, seals again under the current secret what only the one before opens; its answer says when the secret before can go, and a value neither opens is left and counted.
That step covers every row that keeps a sealed value.
Why: a console started with another secret opens nothing sealed before, so a secret that leaked cannot be replaced without every sealed value being entered again; a rollout runs `migrate` while replicas of the configuration before still serve, which do not have the new secret to open with.
Rejected: sealing again as a value is read, since a value nobody reads stays under the secret before and nothing says when it can go; a list of secrets of any length, where a rotation needs one; a version of the key in each sealed value, since opening already says which secret a value is under.
Spec: [deploy/README.md](../../deploy/README.md), "Rotating the secret".

## ADR-0017: The reference deployment is the image on AWS behind Cloudflare, written as a skill

The reference deployment is a skill, `skills/deploying-a-console`: an agent on the person's machine goes from a cloud account and a domain to a console that is signed in to, shows the cost of each size before anything is made, and leaves a deployment repository of the organization's that builds the image and redeploys on every push, `migrate` first.
The shape is one for every size: the image as container tasks with no load balancer, reached only through a tunnel whose connector runs beside the `api` container, a managed PostgreSQL, a bucket, and the secrets in the platform's store.
The code stays tied to no cloud (ADR-0002).
Why: a person who is no developer has to get from an empty cloud account to a console their organization signs in to, cheap for one person and still right for a hundred.
Rejected: a load balancer, which the tunnel makes unnecessary; functions, since the roles are long-lived; a virtual machine with compose, nobody's to patch and back up; Cloudflare Access in front of the console, a second sign-in that `console login` cannot pass; the deployment's definitions in this repository, which is public;
a serverless database by default, which the console's listening connection and its sweeps keep from pausing; AWS App Runner, which takes no new customers and is in maintenance.
Spec: [deploy/README.md](../../deploy/README.md), "The reference deployment"; [SKILL.md](../../skills/deploying-a-console/SKILL.md), "Deploying a console for an organization".

## ADR-0092: The image of a release is published, and the smallest install is made from a bundle

The release workflow publishes the image of each release beside the package: built from the same commit, at the package's version, pushed to the container registry of the repository's own host with the token of its job and no stored secret.
The published image is the console as the repository has it; one with plugins or an organization's own pages is built by that organization, which trusts the code it builds in (ADR-0049).
The smallest install is the image beside PostgreSQL on one host, with its packs in a directory (ADR-0031); the script that makes it takes no secret as an argument, which a shell's history would keep, and prints none.
An installation without internet is made from a bundle: one directory with the images, the files an installation runs, the command as a cache npm installs from and the digest of every file, and nothing of an installation's own.
Why: building the image puts a toolchain before trying the console; a closed network needs what arrives checked, and the command's tarball alone installs nowhere without a registry.
Rejected: an image for every commit of `main`, one deployment's cadence; an installer piped into a shell from a URL, since the script must travel with the files it runs.
Spec: [deploy/releasing.md](../../deploy/releasing.md), "Building a release"; [deploy/README.md](../../deploy/README.md), "Installing with the script" and "An installation without internet".

## ADR-0249: What is built from and run is named by its digest, and the image of a release is attested

Every image a file of the repository builds from or runs, but for the containers CI starts for its own tests, is named by its version and its digest: the digest is what is fetched, and the version is for the reader and for Dependabot, which moves both.
The release workflow attests the image it built, in a job of its own after the build: it signs with the short-lived identity of that job, and attests only the digest the build job of the same run pushed.
The install script writes the image it pulled into the settings by its digest, so that a restart runs that image whatever the tag means later.
Who built the image is checked where that is asked for (`--verify`).
An offline installation is held to the bundle's digests, or is not made.
Why: a tag means what its registry says at that moment, so an installation restarted later could run another image with nobody having chosen it; a build's own provenance is signed by nobody, and a bundle checked only where its file of digests is there is not checked.
Rejected: the check by default, since most hosts have neither tool it needs; attesting in the job that builds, the identity to sign with beside the build; a key of the project's own, a secret to store and rotate; a later run attesting the image under a release's name, which signs whatever the name means by then; a digest for the containers CI starts, of which nothing is shipped.
Spec: [deploy/README.md](../../deploy/README.md), "Verifying a release", "Installing with the script" and "An installation without internet".

## ADR-0171: The smallest install registers its GitHub App from a manifest, with one press

A script of the skill `deploying-a-console` registers the GitHub App people sign in through: its page on the loopback posts a manifest to GitHub, a person signed in there confirms with one press, and the script exchanges the code GitHub sends back.
A skill's folder is carried by the pack, the package and the image, so one file serves the install script, which runs it in a container of the image, and the deploying skill.
The manifest asks for the least; what GitHub hands back is untrusted, and never printed, an argument or a chat message.
A person's own app is registered public, since GitHub lets nobody but its owner sign in with a private one, and an organization's private unless the console is said to take in people from outside it.
The install script turns signing in on and makes the first administrator with the image's role `admin` (ADR-0244).
A skill, `trying-a-console`, takes a trial on one machine to a first task worked to its end.
Docker knows an installation by a name every checkout has alike, so the script stops, before it changes anything, where another folder's of its name is there whose database its password, as compose reads it, does not open, and `--name` makes a second console beside it.
Why: nobody can sign in to a console just installed until a person fills a form at the provider and carries two secrets into a file.
Rejected: a name made of the folder, under which an installation that was moved would begin an empty database;
a first administrator let in without a provider on the loopback, where a request through a proxy on the machine arrives too; one GitHub App of the project's for every installation, which every console would depend on; the registration served by the console before a provider is set, where whoever reaches it first names its provider;
a command of `console` for it, which is the board's client, while a console's host need not have Node.js.
Spec: [deploy/README.md](../../deploy/README.md), "Installing with the script"; [SKILL.md](../../skills/trying-a-console/SKILL.md), "Trying the console on one computer".

## ADR-0343: A release is published only from a commit whose checks passed, which it waits for

The release workflow starts on the same push as the checks, and before it packs anything it asks for the checks' run of that commit and waits for the verdict: success alone lets it go on, and a run that failed, was cancelled or did not end in time ends the release.
On `main` every commit's checks run to their end in a group of their own, and the release's runs go one at a time, in the order of the pushes, none dropped.
The pull request that bumps the version waits for nothing, since it publishes nothing.
Why: every push to `main` may ship, and the two workflows started side by side, so a release could be published while the checks of its commit failed, or after the next push had cancelled them.
Rejected: the checks as jobs of the release workflow, which runs them twice on every push from two lists to keep equal;
starting the release when the checks end (`workflow_run`), which runs as the head of the default branch and not as the commit that was checked; a required check on `main`, which ends the direct pushes the agreement has for now; cancelling the checks of an older commit of `main`, which leaves the commit a release is made from without a verdict.
Spec: [deploy/releasing.md](../../deploy/releasing.md), "Building a release".

## ADR-0344: Moving up is tested from the release before, the way back is promised from 0.9.0, and migrations only add

Every change is tried on the image it builds: an installation of the release before, with work in it, is moved to that image by its `migrate` and its roles and held to everything it kept, and where the release before is 0.9.0 or later that release runs and writes the plain things of a board on the migrated database again, the way back an operator is promised.
A migration added from 0.9.0 on only adds, in either database, and `pnpm check` fails closed: it passes what it knows to be harmless to the release before and refuses all else, unless a comment above it answers.
Rows changed, and what is not proved harmless, are answered for with any release, by why the one before runs on them.
A removal, and whatever binds what a release before writes or removes, is a break: it comes only where a `Breaking:` entry may, with the first release of a line, and takes only what no release of the line before needs, so its answer names the release that stopped needing it, the first of the line before at the latest.
Within a line every migration only adds, so the way back holds to any release of the same line and of the line before.
The versioning writes down which migrations a release holds; those of before 0.9.0 are free.
Why: what an installation holds is lost by one migration nobody tried against data, and a way back is kept only where the release before is run on the new schema.
Rejected: a test on an empty database, which finds what fails and not what loses; a dump of an old database as a fixture, which ages and holds what nothing writes any more;
the way back promised before 0.9.0, whose migrations were written under no such rule; down migrations, which lose what the later release wrote and are run by nobody until the day they must work; refusing every contraction, since what a line of before read goes some day;
a removal within a line under a reviewed comment, which leaves the way back to one reading; a list of the statements to refuse, which passes what it does not name.
Spec: [deploy/releasing.md](../../deploy/releasing.md), "Testing a move between releases"; [deploy/README.md](../../deploy/README.md), "Rollout contract".

## ADR-0345: An installation moves to another release with its own script, which never moves it back unasked

`install.sh --update` moves the files of an installation to the newest release of the line of versions it runs, and `--release` to the one named: the image of that release is taken first, its tag is checked out, from a tag or a branch alike, and the script of those files takes over with the settings kept.
The next line is said in the run's last line and crossed by name alone, one by one, once what the changelog marks `Breaking:` was done.
A run that was not asked to moves no installation back: which release runs is read from the settings, else from the label of the image that runs, or the run stops.
A move stops with nothing changed over changes and commits made on the host, named with the way to carry them over, and starts no release before 0.9.0.
Where the console does not start, the script says so, that nothing kept was removed, and the two ways on; every run names the release that answers, read from the running console.
A restore is a script, `restore.sh`: it restores beside the live board, then changes two names in one transaction, and never removes what was live.
One restore runs at a time, and an undo goes back over the last one alone.
Why: the contract named a way to a newer release that moves nothing in a clone of a tag, which is what the trial's skill makes; no backup and no order of a restore were written down; and an older checkout run again put an older console in the place of a newer one.
Rejected: `git pull`, right on a branch alone and moving to whatever `main` holds, released or not; an updater of its own, a second script to keep equal to the first;
the newest release whatever its line, which crosses a line on the day an operator wanted a fix;
the newer script fetched from an address and run, which no tag of the checkout names; a restore over the database that is there, which loses the only copy of what was written since; a backup the console makes of itself, which needs a place off the host that only its operator has.
Spec: [deploy/upgrading.md](../../deploy/upgrading.md), "Moving to a newer release" and "Restoring a backup".
