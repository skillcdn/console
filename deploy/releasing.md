# Building, testing and releasing the image

For whoever maintains this repository: what a release is published from, how the image is tried on a real installation, and what is set at GitHub and on the registry.
Whoever runs a console needs none of it: [README.md](README.md) is theirs, and says how an image of a release is verified.

| File | What it does |
|---|---|
| [`test-installation.mjs`](test-installation.mjs) | Moves an installation with work in it from the release before to an image, and back where that is promised, and holds it to what it kept ([Testing a move between releases](#testing-a-move-between-releases)). |
| [`test-restore.mjs`](test-restore.mjs) | Holds `restore.sh` to losing no board, on an installation of its own ([Testing a restore](#testing-a-restore)). |
| [`test-stop.mjs`](test-stop.mjs) | Stops an `api` and a `worker` of an image while each waits for the database, and holds them to the end the contract promises ([Testing a stop](#testing-a-stop)). |
| [`../.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Lint, build, typecheck and tests, a secret scan, and an image that is built and then exercised. |
| [`../.github/workflows/release.yml`](../.github/workflows/release.yml) | Versions and publishes `@skillcdn/console` from the pending changesets, with provenance and no stored secret ([ADR-0007](../docs/adr/repository.md)), then builds, pushes and attests the image of that commit ([Building a release](#building-a-release)). |

CI's image job exercises the image: its exit codes, `migrate`, readiness, the page, the license, the console's own pack, the user it runs as and a clean stop;
then its roles stopped while the database holds them up, an installation of the release before moved up to it, and a backup restored under it;
and at last a bundle made of it, from which the smallest install is brought up with nothing fetched, and refused where a digest is missing, a file differs or a verified image is asked for.
It needs no secrets.
On `main` every commit has a run of its own, which no later push cancels, since a release waits for the run of its commit; on any other ref a newer push cancels the run before it ([ADR-0343](../docs/adr/deploy.md)).

## Building a release

Nothing is published from a commit whose checks did not pass ([ADR-0343](../docs/adr/deploy.md)).
The release workflow starts on the same push as CI does, and before it packs anything a job of it asks for the CI run of that commit and waits, up to 45 minutes (`scripts/await-checks.mjs`): it goes on where that run ended in success, and ends the release where the run failed, was cancelled or did not end in time.
The newest run of the commit counts, and its newest attempt: where a run failed for a reason outside the change, run its failed jobs again (`gh run rerun <run id> --failed`), and then those of the release's run.
The runs of the release workflow go one at a time, in the order of the pushes, and none is dropped while another waits for its checks.
The pull request that bumps the version waits for nothing, since it publishes nothing.

CI builds the image on every change and exercises it, and publishes nothing.
The release workflow does, once the package of a release is published ([ADR-0092](../docs/adr/deploy.md)):
it builds the image from the same commit and pushes it to this repository's own container registry as `ghcr.io/skillcdn/console:<version>` and `latest`, for `linux/amd64` and `linux/arm64`, with the build's provenance and a list of what it contains, signed in with the token of its own job, so that no secret is stored for it.
A version the registry has is never built again.
The image is built by the run that published the package and by no later one: where its job fails, run that run's failed jobs again (`gh run rerun <run id> --failed`), since a later push to `main` finds the version on the registry of packages and builds nothing.
The image's version is the package's, and the command and the console of one version go together.

A job of its own then attests the image under its digest ([above](README.md#verifying-a-release)), once it has read that the release's name means, in the registry, the image the job before it pushed.
The job that builds holds no identity to sign with; the one that attests holds one, the right to write the attestation, and nothing else.
Where it fails, the release has its image and no attestation, and `--verify` refuses it: run that run's failed jobs again, as above, which attests what the run built.
No later run does, because a run attests only what it built.
A build job that pushed the image and then failed leaves a release that is never attested, since running it again builds nothing: the next release is the way on.

A deployment may run that image, or one of its own:
built from the commit of a release (its tag, `@skillcdn/console@<version>`) with `docker build -f deploy/Dockerfile`, and not from a commit of `main` between a change that raised the oldest command the console takes and the release that carries it,
which refuses every published command ([the gotchas](../docs/agreement/gotchas.md)), or from the published image with the organization's plugins and pages in it ([Plugins in the image](README.md#plugins-in-the-image)), tagged and pushed to whatever registry the deployment uses, by whoever operates it; none of that lives here.

## Testing a move between releases

What a release keeps for whoever runs an installation is tried on the image itself ([ADR-0344](../docs/adr/deploy.md)).
[`test-installation.mjs`](test-installation.mjs) starts the release before as an installation of its own, a database, a network and the roles `api` and `worker`, and puts work into it:
a person with a token, a project, a goal, a task, a comment with a file, a page, a run with a report and a link, a decision that waits, an agent account, a secret sealed for it and a session of its own.
It has that release make, change and take away the plain things of a board, a team, a person taken out and a plugin's rows among them, with texts too long for an index, and keeps what each write was answered.
It does not write everything a release can: some thirty tables are met by none of its writes, and the head of the script lists what is written and what is not, of which it proves nothing.
It first runs the `migrate` of the image under test on a copy of that database, and compares the copy with one left alone: every row of every table must be there after it, with the value it had in every column both schemas have, and a table or a column that is gone is a difference too.
A difference fails the test, unless the list the script keeps (`ANSWERED`) answers for it by table and column, with the reason and the release whose migrations make it: a statement that changes rows, or takes something away, wants its entry there as well as its comment in the migration.
Rows a migration adds are no difference.
It proves this of the tables that hold a row, and names the ones that hold none, of which it proves nothing: work of a new kind is put in where a migration is to be held to it.
It then runs that `migrate` beside the running roles, starts the image on the same database, and holds it to what was written: every read answers it, the file byte for byte, the secret opened by the account, the events of before in the feed, and the release that answers is the one of the checkout.
Where the way back is promised, from a release before that is 0.9.0 or later, it also holds the release before on the migrated database, before the new image starts and again after it wrote, and holds that release's own `migrate` there to the same comparison.
Each time that release writes all of it again, changes and takes away what stood there while the database moved and what the new image made, and every answer must be the one it gave before the move.

```sh
docker build -f deploy/Dockerfile -t skillcdn-console .
node deploy/test-installation.mjs upgrade --image skillcdn-console            # from the release before
node deploy/test-installation.mjs upgrade --image skillcdn-console --back     # and back, promised or not
node deploy/test-installation.mjs upgrade --image skillcdn-console --from ghcr.io/skillcdn/console:0.9.0
```

The release before is the newest version of the changelog that the registry of the releases has an image of, which is public: the test signs in nowhere, and needs docker, Node.js 24 and nothing else.
What it starts carries the name of its run and is removed however it ends; it publishes no port but on the loopback, and touches no installation of the host.
CI runs it in the image job on every change, so a change whose migrations lose a row or a value of what this installation holds, or that the release before cannot run beside, fails before it is merged or released.
The moves an operator makes by hand, with the scripts, are [upgrading.md](upgrading.md).

## Testing a restore

[`test-restore.mjs`](test-restore.mjs) makes an installation of its own from the files of the checkout, takes its backup with the commands of [upgrading.md](upgrading.md#a-backup), read out of that page, writes to the board after it, and runs [`restore.sh`](restore.sh).
It runs it where it must refuse: a backup cut short, spoiled, or of another database, one with a role the server refuses, one that lost a row on the way, a disk with too little room, a `psql` open in the database before or meanwhile, a console elsewhere that signs in again, one that opens another database, a database put aside by hand.
It restores a workspace's copy with the commands of [moving.md](moving.md), in the place of a database that is a role's of the operator's own, and a backup as the plain role an adoption asks for, both with what a plugin keeps under row security.
It stops the script after every step that changes something, by a signal, with the `runner` beside the `api`, and by a kill, and runs it again; and it undoes it, stopped after each step the same way, over a board that was itself restored.
It strikes it as Ctrl-C does in the middle of a call, the change of names among them, and again and again on its way out, and holds its last words to what the database says then and later.
It restores a backup a second time with `--no-start`, over a board that a later release has migrated since too, and asks docker whether the console is stopped.
It runs a second restore, and an undo, while the first waits for the console to stop.
Each time it asks the database which board is live and whether the other is there whole.

```sh
node deploy/test-restore.mjs --image skillcdn-console           # all of it; or name parts: refuses copy signals kills once rests two undo
```

It needs docker, Node.js 24 and bash, touches no installation of the host, and removes what it made however it ends; CI runs it in the image job on every change.

## Testing a stop

[`test-stop.mjs`](test-stop.mjs) starts a database and an `api` and a `worker` of the image on it, with `SHUTDOWN_GRACE_SECONDS=2`, and has another session hold every table, as a long migration does.
Once a request of the `api` and the first pass of the `worker` wait for one, it stops each as a platform does, with `SIGTERM`: it must have ended with `0` in under four seconds, have said that it was cut off, and have left no session at the database.

```sh
node deploy/test-stop.mjs --image skillcdn-console
```

It needs docker and Node.js 24, takes about half a minute, publishes no port but on the loopback, and removes what it made however it ends; CI runs it in the image job on every change.

## Repository settings checklist

Set once in GitHub and on the registry; none of it can be expressed in files here.

- Branch protection on `main` is intentionally off for now: maintainers push directly ([AGENTS.md](../AGENTS.md)).
  When the team moves to pull requests, require them together with the `CI` checks and a linear history.
- Enable secret scanning with push protection, Dependabot alerts and private vulnerability reporting.
  The version updates Dependabot proposes are configured in the repository itself ([`.github/dependabot.yml`](../.github/dependabot.yml)), nothing to set here.
- Actions: default `GITHUB_TOKEN` permission read-only; require approval before running workflows from first-time contributors.
  Allow GitHub Actions to create and approve pull requests (`Actions > General`): the release workflow opens its version pull request with that, and fails at that step without it.
- On npm, `@skillcdn/console` has this repository registered as its trusted publisher, and then requires two-factor authentication with tokens disallowed.
  The publisher is GitHub Actions with organization `skillcdn`, repository `console`, workflow filename `release.yml` (the file name alone, not its path) and no environment name, and its allowed actions include `publish`.
  The four fields must match the run exactly: otherwise the registry answers the publish with `404 Not Found`.
  Without the `publish` action it answers `403 OIDC permission denied for this action`, since only staged publishes are allowed by default.
  Either way the Publish job fails within a second and nothing is published, so the run can be repeated once the publisher is right.
  A registration is pending until the workflow publishes through it once, and expires after two days unused: a package that saw no release in that time needs it registered again before its next one.
- A new package's first version is published by a maintainer by hand, before its publisher can be registered; `@skillcdn/console` is past that since 0.1.0 ([ADR-0007](../docs/adr/repository.md)):
  from a clean checkout of the commit on `main` that the version pull request made, `pnpm install --frozen-lockfile`, `pnpm turbo run build --filter=@skillcdn/console`, then `pnpm --filter @skillcdn/console publish --access public` with the registry's one-time password.
  The Publish job of that commit fails, as expected, with `404`; register the publisher right after, and make the next release within two days so that the registration is used.
- The image's package at the repository's host, `console` under Packages, is public, and the repository may write it: the first run of the release workflow's image job makes the package, private as every new one is, so a maintainer sets its visibility to public once, and under its settings, Manage Actions access, gives this repository the role Write.
  Nothing else is stored for it: the job signs in with its own token.
  The attestation of the image needs no setting: it is signed with the identity of its job and written with that job's token.
- The repository's About is set: a description of one sentence, the website pointing at the pack's page on SkillCDN (`https://skillcdn.ai/gh/skillcdn/console`), and the topics `skillcdn`, `ai-agents`, `mcp`, `console` and `typescript`, by which the repository is found.
- No cloud credentials, environments or deployment secrets belong to this repository.
  If a workflow here ever asks for one, that is a mistake.
