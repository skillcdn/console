# Upgrading an installation

For whoever keeps a console running: what an installation holds, the backup that comes before every move, the way to a newer release and the way back, and how a backup is restored, on the same host or on a new one ([ADR-0345](../docs/adr/deploy.md)).
The commands are those of the smallest install, the one [`install.sh`](install.sh) makes from [`compose.yaml`](compose.yaml) ([README.md](README.md#the-smallest-install-and-a-closed-network)).
They are run in the directory that holds `compose.yaml` and the settings file `.env`, where the script is `./install.sh`: `deploy/` of a checkout, or the directory an installation without internet was made in.
Each was run as it is written here against an installation made for the purpose, with work in it that was read back after each move and each restore.
A deployment on a platform holds the same things in the platform's services and keeps the same order with the platform's tools; for the reference deployment that is [running-it-again.md](../skills/deploying-a-console/references/running-it-again.md) of its skill.

## What an installation holds

| What | Where the smallest install keeps it | Without it |
|---|---|---|
| The database | The volume `postgres-data` of the compose project, `skillcdn-console_postgres-data` unless the installation was made with `--name` | Everything on the board is gone: the people with their tokens and sessions, the projects and what is on them, the agent accounts with their secrets and transcripts, what the plugins keep, and, where no bucket is set, the files. |
| The files | Rows of the database; where the settings name a bucket (`S3_*`, [The bucket](README.md#the-bucket)), its objects | The board still names a file that was handed in or attached, and nobody can read it. |
| The settings, `.env` | Beside `compose.yaml`, readable by its owner alone | Two of its values cannot be made again, `AUTH_SECRET` and `POSTGRES_PASSWORD` (below); the rest is written or registered again. |
| The packs | `packs/` beside `compose.yaml`, or the directory `--packs` named | The organization's packs are not served until the directory is synchronized again from where they are kept; nothing of them is in the database. |
| The plugins' code | The organization's own image, or the directory mounted at `PLUGINS_DIR` | Built again from the list and its lockfile ([Plugins in the image](README.md#plugins-in-the-image)); what the plugins keep is in the database and among the files. |

- **`AUTH_SECRET`** keys everything the console seals.
  A console started with another one answers as before and opens none of it: the pack tokens of the workspace and of its projects, a plugin's secret settings, every value of an agent account's secret store, the secrets offered to one that still wait,
  the sign-in to a product that a person linked for an account the console runs itself ([Agent accounts at the console](README.md#agent-accounts-at-the-console)), and the grant the Workspace's directory is read with.
  An agent account that asks for its secret is answered `409 secret.unreadable`, and each value is entered again by whoever holds it; a product's sign-in is linked again on the account's page.
  People stay signed in and every token goes on working: those are kept as hashes, which no secret opens.
- **`POSTGRES_PASSWORD`** is the password the database in the volume was made with.
  A settings file made anew carries another one, which that database refuses; a backup restored into a new installation takes the new installation's.

Not of the installation: the command, the desk and the `runner.json` on each agent account's machine, and the token each person's command holds.
A restored console knows them as it did, by their hashes.

## A backup

Before every move, and as often as the work is worth: nothing of the smallest install backs itself up.

```sh
umask 077
docker compose exec -T postgres pg_dump -U console -d console --format=custom > console-backup.dump
docker compose exec -T postgres pg_dumpall -U console --roles-only --no-role-passwords > console-backup-roles.sql
cp -p .env console-backup.env
```

- **`umask 077`** has this shell write files that their owner alone reads: the first of the three holds everything on the board, and the third every secret.
  From 0.9.0 on a checkout ignores the three names and keeps them out of an image built there (`deploy/console-backup*`), so that neither a commit nor `--build` takes them along.
  A checkout of a release before that does not: there the three are moved out of it at once, `mv console-backup* <a folder of its own>`.
- **The first** is the database as it stood at one moment, taken while the console runs: nothing is stopped for it.
  `docker compose exec -T postgres pg_restore --list < console-backup.dump | grep -c "TABLE DATA"` says how many tables it holds the rows of, which is no proof: a backup is proved by restoring it once, as [a new host](#a-new-host) does.
- **The second** names the roles of the database and holds no password: the console's own, and one for each plugin that keeps a schema of its own (`storage:sql`), which owns the plugin's tables.
  The first file does not carry them, and is refused on a host that has no such role.
- **The third** holds every secret of the installation.
  It is kept as the settings are, readable by its owner alone, and not beside the database's copy where another place can be had: whoever holds the two opens everything that was sealed.
- **A bucket**, where the settings name one, is copied by the store's own means after `pg_dump`: an object is written once, under the digest of its bytes, so the later copy holds what the earlier file names.
- **The packs** are copies already, of where the organization keeps them.

The three files leave the host: a backup on the disk that fails is none.

## Moving to a newer release

Read what the releases passed over say first, in the changelog, `packages/console/CHANGELOG.md` of the repository: a release that begins a line of versions names what goes before the console and what follows it ([versions](../docs/specs/versions.md#to-the-next-line)).
Then take [a backup](#a-backup).

**From a checkout**, which is what a clone of a release is:

```sh
./install.sh --update              # to the newest release of the line the installation is on
./install.sh --release 0.9.1       # or to the one named
```

A line of versions is a version's first two numbers, 0.9 say, and `--update` stays on the line of the release that runs.
Where a newer line is out, the last line of the run says so and nothing moves there: a line is crossed by name, `./install.sh --release 0.10.0`, once what the changelog marks `Breaking:` under the releases of that line was read and what comes before the console was done, the plugins published for that line among it ([versions](../docs/specs/versions.md#to-the-next-line)).
Lines are crossed one by one: where several are out, the script names the next one and the way to it, and from there the one after.

The script reads the releases from where the checkout was cloned, and takes the image of the one it moves to before any file moves: a release whose image is not published yet changes nothing.
It then checks out the tag of that release and hands over to the script of those files, which runs that release's `migrate` and then starts it, with every setting kept ([Rollout contract](README.md#rollout-contract)).
A checkout of a tag and one of a branch are moved alike, and are at the tag afterwards.
The other options go with it as with any run: `--verify` checks the image of the release moved to.

It stops with nothing changed, and says which of these it met:

- **Files of the checkout changed on the host** and not committed, which the move would write over.
- **Commits made on the host**, which no branch of the remote and no tag has, a volume put elsewhere in `compose.yaml` say: the move would start the console without them.
  The script names them and prints the commands that carry them over, to be run one by one: what is there is kept under a name, the commits are put on top of the release, and the console is started from that, in the same line, so that nothing starts where git stopped at a conflict.
  Where one of them is a merge, it is the release that is merged into them.
  What a fork keeps on a branch of the remote the checkout was cloned from is the remote's, and is the fork's to bring to the release.
- **Nothing says which release runs**: the settings name the image by `latest` or by a digest alone, and neither the console's container nor that image names a version in its label, as the images of the releases do.
  The release is then named, `--release <version>`.
- **The remote knows no release as new as the one that runs**, as a mirror that stood still does: `--update` moves nothing back.
- **Git refuses the checkout**, as it does one another user cloned: git's own words are printed, and the script is run as that user.

**Where the console does not start**, the script ends by saying so: after a `migrate` that failed the console is stopped, and stays so until one of two things is done.
Nothing that was kept was removed: the database, the files and the settings are there, and whatever part of a `migrate` was applied, the release that ran before runs on it where that release is 0.9.0 or later ([Moving back](#moving-back)).
Why is in what the script printed above its last lines, and in `docker compose logs migrate api`.
Either what those lines name is mended and the script run again, which goes on from where `migrate` stopped; or the installation goes back to the release that ran before, with the command the script prints, `./install.sh --release 0.9.0` say.
To a release before 0.9.0 it prints the three commands, the first of which restores the backup, as [Moving back](#moving-back) says.

A run that went well ends by naming the release that answers, read from the running console:

```text
SkillCDN Console 0.9.1 is running at http://127.0.0.1:11199 (image ghcr.io/skillcdn/console:0.9.1@sha256:...).
```

The same is read at any time from the header every answer of the API carries:

```sh
curl -sD - -o /dev/null http://127.0.0.1:11199/api/v1/me | grep -i '^console-version'
```

**An installation with an image of its own**, an organization's with its plugins or its pages, keeps that image: `--update` moves the files and says so.
Build the organization's image from the image of the new release, and name it in the same run: `./install.sh --update --image <the new image>`.

**Files of a release before 0.9.0** have a script that knows no `--update`, and `git pull` in a clone of a tag moves nothing.
Their one move is made by the script of 0.9.0, put beside the one that is there, and every later one by the script itself.
[The backup](#a-backup) taken before it is moved out of the checkout first, whose files keep it from no commit yet:

```sh
git fetch origin tag "@skillcdn/console@0.9.0"
git show "@skillcdn/console@0.9.0:deploy/install.sh" > install-0.9.0.sh
bash install-0.9.0.sh --release 0.9.0 && rm install-0.9.0.sh
```

It stops at the same things as above, commits made on the host among them, and prints the same ways on.
Once the console runs by one of those, `install-0.9.0.sh` is no longer needed and is removed.

**Without internet**, the bundle of the newer release is made where there is internet ([An installation without internet](README.md#an-installation-without-internet)) and carried in.
Its files are put over the installation's, in the directory that holds `.env`, and its script is run there:

```sh
cp -R <the new bundle>/. .
./install.sh --offline
```

Run from the new bundle's own directory instead, the script finds no settings and makes new ones, whose database password the database that is there refuses: the script fails, `migrate` logs `password authentication failed`, and the console is down until the script is run in the installation's directory.
Nothing is lost by it.

Every change to the console is tried this way before it is released: an installation of the release before, with work in it, is moved to the image of the change and held to what it kept ([Testing a move between releases](releasing.md#testing-a-move-between-releases)).

## Moving back

From 0.9.0 on, an installation runs any release of the line it is on, and any release of the line before, on the database as it now is ([Rollout contract](README.md#rollout-contract)).
Within a line a migration only adds, and the first release of a line takes away only what no release of the line before uses.
What the later release wrote and the earlier one does not know is left as it is.

```sh
./install.sh --release 0.9.0       # the release before, named
```

The files and the image go back, the `migrate` of the earlier release finds nothing to apply, and the script names the release that answers.
Moving back is always asked for by name: run with nothing asked from files older than the release that runs, the script stops and says the two ways on, and `--update` goes to no release older than the one that runs.
An installation with an image of its own names that of before in the same run, `./install.sh --release 0.9.0 --image <the image of before>`, and one without internet puts the files of the bundle of before over its own and runs `./install.sh --offline`.

What moving back costs beside the console, the commands on the agents' machines and the plugins in the image, is in the [rollout contract](README.md#rollout-contract).

To a release two lines back, or before 0.9.0, nothing is promised, and the script starts no release before 0.9.0: named one, it stops and says so.
The way back there is the backup taken before the move, restored first, by the script of the files that are here, and the files of that release taken after it:

```sh
./restore.sh --no-start <the folder of the backup>
./install.sh --release 0.8.3 --no-start
docker compose up -d
```

The first line leaves the console stopped with the board of the backup under it ([Restoring a backup](#restoring-a-backup)), whether or not that backup was restored here before; the second takes the files of 0.8.3 and names its image in the settings, and the third starts it, which nothing does before the board it knows is there.
Those files have no `restore.sh`: to have the later board back, move the files forward by hand, [above](#moving-to-a-newer-release), and undo the restore with the script that is there again.

## Restoring a backup

```sh
./restore.sh <the folder of the backup>
```

The folder is the one that holds `console-backup.dump` and `console-backup-roles.sql`, `.` where they still lie beside `compose.yaml`.
Say first, to whoever works on the board, from when the board will be: what was written after the backup is not in it.

**The room it takes** is more than a second board, on the disk the database lies on: the backup's board, beside the one that is live, which is kept, and what the server writes into its own log meanwhile, up to twice as much again and no more than its `max_wal_size`, a gigabyte unless set.
The script reckons both before it makes anything, the board from the rows of the backup, and stops with what is needed and what is free where they do not fit with 128 MB left over.
Rows are reckoned by their length, and a long text is kept shorter than it is, so a board may turn out smaller than that: `--no-room-check` begins all the same.
Whatever was reckoned, the restore is ended before the disk is full, and the board that is live goes on: a server with no room left for its log stops, and does not start again until the disk has some.

[`restore.sh`](restore.sh) never writes over the board that is live, which is the only copy of what was written since the backup:

1. It stops where a compose file of the operator's own has the console open another database than `console` of the installation's `postgres`: that is the one it restores.
   It stops too, naming who, while somebody else is signed in to the database, with a `psql` say, or a console that is none of this directory's: a database that is held open cannot change its name.
   It reads the backup whole, stops at one that was cut short or is none, and asks for the room.
2. It restores the backup into a database of its own, `console_restoring`, while the console goes on, and makes the roles this host lacks.
   That database is made as the live one is: of the same owner, where the console signs in as a role of the operator's own, with who may sign in to it and what is set on it.
   Then it holds each table to the number of rows the backup says it has.
3. It stops the console, every service of the compose files that opens the board, the `runner` among them, and changes two names in one transaction: what was live becomes `console_before_<moment>`, and the restored board `console`, which is the name the console opens.
4. It runs `./install.sh`: the `migrate` of that brings a backup of an earlier release to the release of the files, and the console, as it starts, gives each plugin's role its password again.
   With `--offline` it starts the console as an installation without internet does, and with `--no-start` it leaves it stopped.

Whatever goes wrong before the names are changed leaves the board that was live as it was, with what was stopped of its console running again, and the script's last words say so, after Ctrl-C too.
Where they are changed already they say that, which board is live, and that the script is to be run again.
It is run again after anything that stopped it, a host that went down among them: it begins anew, or finds the restored board live already and starts its console.
One run works at a time: another one, an undo too, waits a moment for it, says so and changes nothing.
Pointed again at a backup the live board was restored from, it restores nothing a second time unless it is told `--again`.
With `--no-start` it does so too where a later release has migrated that board since, whose files may not be the ones that start next: the migrated board is put aside like any other.
The copy of a workspace that becomes a console of its own is restored by the same script, `--copy` and its file named ([moving.md](moving.md)).

The board that was live before comes back with one command, for as long as it is there:

```sh
./restore.sh --undo
```

It changes the names back the same way, and what was written on the restored board since is kept as `console_restored_<moment>`.
It undoes the last restore and no more: stopped, or run once more, it finds the board it brought back, says so and starts its console.
Where that board was itself restored, the script ends with the command that undoes the earlier restore too, `./restore.sh --undo <moment>`, and only that goes on to it.
Where no database is named `console`, as a restore made by hand can leave it, it gives the board that was live last its name back.

Prove the restored board before anything is removed: the script names the release that answers, a person signs in and finds their work, a file opens, an agent account reads a secret of its own.
Only then is the room given back, with the command the script ends with, which it never runs itself:

```sh
docker compose exec -T postgres dropdb -U console console_before_<moment>
```

### Whoever was erased since

A backup, as every copy of a board, holds its members as they were when it was taken: whoever was taken out or erased after it is in again on the board it restores, by name and with their sessions, and may sign in.
The board that was put aside says who they are, by the ids both boards know them by, for as long as it is there: ask it before it is removed.

```sh
docker compose exec -T postgres psql -U console -d console_before_<moment> -c "SELECT id, erased_at IS NOT NULL AS erased FROM people WHERE status = 'deactivated'"
docker compose exec -T postgres psql -U console -d console -c "SELECT id, login, status FROM people WHERE erased_at IS NULL AND id IN ('<id>', '<id>')"
```

The first names everyone who was out, and the second who of them the restored board still knows.
An administrator takes each of those out again on the People page, and erases again whoever was erased ([Erasing a member](../docs/specs/rest/erasing-a-member.md)).
On the restored board an erasure waits its seven days as any does; `console person erase <member> --for-good --now` begins it at once, for an administrator who runs the whole console: one of several workspaces, for one who [operates the deployment](workspaces.md#the-operators-pages) too.
Whoever waited to be erased when the backup was taken waits there again, by the day their row on the People page says: call off what was called off since.
Where that day is more than an hour past, the console waits one day more, once, before it begins.
The backup holds them still, and so does the board put aside of whoever is erased from now on: let go of both when you no longer need them.

An empty board put aside, as on [a new host](#a-new-host), knows nobody: that the first question answers no row says nothing there.
The old host's log says it, where you kept that elsewhere: a line `a member was erased`, and a line `person changed` with the `status` `deactivated`, each have the member's id as `subject`, for the second question.
Without a log the administrators know: ask them before anybody signs in.

**What was removed of someone outside since** (`console person erase --writer`) is there again too, and neither a board nor a log says of whom, since that would keep the id.
The log's line `what someone outside the workspace wrote was removed` has the id of the administrator who removed it as `person`: they know, or whoever asked for it asks again, and it is removed by the same words ([Someone outside](../docs/specs/rest/erasing-a-member.md#post-apiv1outsiderserase)).

### A secret that was replaced since

A backup taken before `AUTH_SECRET` was replaced opens with the secret of then: it is given as `AUTH_SECRET_PREVIOUS` beside the one of now, and sealed again as [Rotating the secret](README.md#rotating-the-secret) says from its second step.
A bucket is restored by the store's own means; objects written after the backup stay in it, named by nothing.

## A new host

1. Carry the three files of the backup, the packs' directory, and the files of the release: a clone of its tag, or the bundle.
2. Put the settings in place before the script first runs, `cp -p console-backup.env .env` beside `compose.yaml`: the script keeps the settings it finds, and says so.
3. Run the script as the installation was first made, with `--offline` from a bundle and `--image` for an image of the organization's own.
   The console that answers is empty.
4. [Restore the backup](#restoring-a-backup): `./restore.sh <the folder of the backup>`, with `--offline` where the script of step 3 was given it.
   What it puts aside here is the empty board, which says nothing of who was taken out or erased since the backup: [Whoever was erased since](#whoever-was-erased-since) says where else that stands.
5. Where the origin people use is the same, nothing is registered again; where it changed, the provider is given the new callback and `--url` the new origin ([Signing in](README.md#signing-in)).

Without the settings of the old host the same steps end in a console that holds the whole board and opens nothing that was sealed, with signing in registered anew: see `AUTH_SECRET` [above](#what-an-installation-holds).
