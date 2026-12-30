# Running it again

A deployment is changed with the same skill, from phase 2:
the plan names only what changes, with today's price where the change bills, the person says the word, the change is made as its row says, and the record, `DEPLOY.md`, is updated with it, in the same push or, where the change made none, in a push of its own, confirmed as phase 8 of [the first deployment](the-first-deployment.md) confirms it.
The skill's own page is read first; its rules hold here as for a first run, and a push is a deployment (hard rule 3).
The record's "How it is run" ([the-record.md](the-record.md)) says the same for the person who runs the console without an agent; the two are kept saying the same.
A command here runs in a shell set as [resources.md](resources.md) "Conventions" says.

| What changes | What it takes |
|---|---|
| A new version of the console | The commit of the newest release tag of the console's line of versions as `CONSOLE_REF` in `deploy/console.env`, found as said below; `console-ui/`, where there is one, moved to the same version of the package, so that the pages and the server stay one release; a push, which builds the image and rolls it, `migrate` first; then the version read back, below. |
| A plugin installed, updated or removed | The package named in `plugins/package.json` at an exact version or a tag of a git host, and the lockfile written beside it: `cd plugins && npm install --save-exact --package-lock-only --ignore-scripts <package>@<version>` (`npm uninstall --package-lock-only <package>` to remove), as [deploy/README.md "Plugins in the image"](/deploy/README.md#plugins-in-the-image) says; then a push, and the plugin enabled on the console |
| A new connector | `CLOUDFLARED_VERSION` in `deploy/console.env`, the connector's newest release, which `gh api repos/cloudflare/cloudflared/releases/latest --jq .tag_name` prints; a push. |
| The next size | The numbers of the task definitions set to the next size's (sizing.md "The sizes"), `API_COUNT` and `WORKER_COUNT` in `deploy/console.env`; to `large`, `deploy/worker.task.json` written as [the-task-definitions.md](the-task-definitions.md) gives it and `WORKER_IN_PROCESS` dropped from the api task; the database's class changed with one command, when nobody works (sizing.md "Growing"); the estimate of the new size at the plan; a push. |
| A person let in or taken out | With an organization at GitHub, in the organization, which the console reads on its own; otherwise by an administrator, on the People page or with `console person add <login>` and `console person deactivate <member>`; no push, since nothing of the deployment changes. |
| An administrator granted, or taken back | The one-off task of resources.md "Phases 6 and 7: the first people, and the proof", `admin grant <login>` or `admin revoke <login>` as its command, which also puts one back where no administrator can sign in any more; no push. A deployment whose `deploy/api.task.json` still sets `ADMINS` keeps those administrators and reads it no more: the line goes with the next push, once they have signed in. |
| A secret rotated | The new value read from a secrets file of the same shape, as in phase 3, never from the chat; the parameter overwritten with the skill's script and the service rolled, so that the tasks start with it (the-record.md, "A secret rotated"); the file deleted again on the person's word; the record's line "a secret rotated", with the date. `AUTH_SECRET` is not rotated this way, since a new value alone opens nothing the console sealed: it has the row below. |
| The console's own secret replaced (`AUTH_SECRET`) | Three steps in the order of [the-consoles-own-secret.md](the-consoles-own-secret.md), each named in the plan, and nothing the console sealed is lost: the pack tokens, the plugins' secret settings and every value of an agent account's store stay, and nobody is signed out ([deploy/README.md](/deploy/README.md#rotating-the-secret)). |
| A console shared with outside teams or customers, each in projects of their own | The settings of [deploy/README.md "A shared console"](/deploy/README.md#a-shared-console): who sees whom, the bytes a project's files may hold together, tokens that end; as lines of the task definitions, with a push, or on the Settings page, with none. |
| Several organizations on one deployment, each a console of its own | Not this skill's, whose resources hold one console: [deploy/workspaces.md](/deploy/workspaces.md) says how such a deployment is set up and looked after. |
| The database restored from its backups | A run of its own, asked for and confirmed step by step, in the order of "Restoring the database" below: what is lost said first, the services at zero, a new instance made from the backups and never over the one that is there, the names exchanged so that no secret changes, a deployment run, the proof, and the record's line. |
| The console paused | Both services at zero tasks and the database stopped, which pauses the deployment at the cost of storage alone, for seven days at most, after which the database starts itself (sizing.md "Growing", "Fewer people"); the reverse resumes; the record says since when. |
| The console removed | A run of its own, asked for and confirmed resource by resource (hard rule 7), as "Removing" below says: a last snapshot of the database first, and the deployment repository kept, with the record of what was removed. |

Some of these need more than their row:

- A new version of the console: the release is the newest of the line of versions the console is on, 0.9 say, found as [the-first-deployment.md](the-first-deployment.md) says under "The console's version" of its inputs, with the pattern `'refs/tags/@skillcdn/console@0.9.*'`.
  A release of the next line, 0.10 after 0.9, is no push alone, and is taken on the person's word alone: where one is out, say so at the plan, and stay on the line unless they ask to cross.
  It takes the commands of the line before still, leaves off every plugin published for that line, and no longer has what that line announced as going.
  So the changelog's `Breaking:` entries are read and each plugin is published for the new line ahead of the push, and the commands and the pages left open follow it, in the order [versions](/docs/specs/versions.md#to-the-next-line) gives: read it at the plan, and name each of its steps there.
  The move from 0.8 to 0.9 refuses the commands of the line before too, as one to a new first number does, and is made in one sitting ([versions](/docs/specs/versions.md#from-08-to-09)).
  When the run is green, read the version back: `curl -sS -D - -o scratch/me.txt https://<hostname>/api/v1/me | grep -i '^console-version'` names the release that answers, which is the check that the move was made.
  From 0.9.0 on a release is moved back the same way, `CONSOLE_REF` set to the commit of the release before and a push: the release before runs on the database as it now is, and no backup is restored for it ([the guide to upgrading](/deploy/upgrading.md#moving-back)), at what the [rollout contract](/deploy/README.md#rollout-contract) says it costs beside the console.
- A plugin installed, updated or removed: a push, which builds the image with the plugin installed and rolls it, `migrate` first.
  Then the administrator enables it on the console's settings page, consenting to what it asks, makes or chooses its board project and grants its roles ([planning-the-board](/skills/planning-the-board/references/setting-up.md)).
- The console's own secret replaced (`AUTH_SECRET`): The new secret rolled out beside the old one; the console's `migrate reseal` run once, whose answer says that nothing is left under the old one; the old one taken out, and its parameter deleted on the person's word ([the-consoles-own-secret.md](the-consoles-own-secret.md)).
  Two pushes, each a deployment.
  The record's line "the console's secret replaced", with the date.

One change takes more than its row:

- A plugin installed, updated or removed: a plugin with `storage:sql` needs the database user to hold `CREATEROLE` and to own the database, as the master user does.
  The record names the plugin and its version.
  What a removed plugin stored stays until an administrator purges it.

## Restoring the database

The database keeps the backups of seven days, and any moment of them is restored into a new instance, never over the one that is there: that one is put aside until the restored console is seen to be right.
It is the way back from data that was lost, and from a move to a release that cannot be moved back from; a release since 0.9.0 is moved back by its tag alone, as above.
The order is written from the AWS CLI's reference (2026-12) and has not been run end to end by this skill: at the plan, read `aws rds restore-db-instance-to-point-in-time help` against step 3, and say at each step what it answered.
Only on request, each step confirmed, in this order:

1. **What is lost, said first.**
   `aws rds describe-db-instance-automated-backups --db-instance-identifier console --query 'DBInstanceAutomatedBackups[0].RestoreWindow'` prints the first and the last moment that can be restored.
   The person names the moment: everything written on the board after it is gone, and they tell whoever works there before anything stops.
   The plan says too that a second database is billed until the one put aside is deleted.
2. **The services at zero**, so that nothing is written meanwhile: `aws ecs update-service --cluster console --service api --desired-count 0`, and the same for `worker` where there is one.
3. **A new instance from the backups**, in the network of the first:

   ```sh
   aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier console --target-db-instance-identifier console-restored \
     --restore-time <the moment, as 2027-01-15T09:30:00Z> --db-subnet-group-name console --vpc-security-group-ids <db security group> \
     --no-publicly-accessible --deletion-protection --copy-tags-to-snapshot
   aws rds wait db-instance-available --db-instance-identifier console-restored
   ```

   `--use-latest-restorable-time` in place of `--restore-time` restores the last moment there is.
   Then hold the new instance to the old one, `aws rds describe-db-instances` of each: the class, the zones, the storage, the days of backups and the security group, and set what differs with `aws rds modify-db-instance` before going on.
4. **The names exchanged.**
   The address of an instance carries its name, so the restored one, once named `console`, is reached by the `DATABASE_URL` the parameters hold, and no secret is read or written:

   ```sh
   aws rds modify-db-instance --db-instance-identifier console --new-db-instance-identifier console-before-<date> --apply-immediately
   # once `aws rds describe-db-instances --db-instance-identifier console-before-<date>` says `available`:
   aws rds modify-db-instance --db-instance-identifier console-restored --new-db-instance-identifier console --apply-immediately
   ```

   Go on once `aws rds describe-db-instances --db-instance-identifier console` says `available`: its address is the one the first had, since the name is.
5. **A deployment run**, which runs `migrate` first and brings the services back to their counts: `gh workflow run deploy.yml`, then `gh run watch`.
6. **The proof**, as the first deployment's: `/readyz` answers `200`, the version is read back as above, a person signs in and finds their work as of the moment, a file opens, an agent account reads a secret of its own.
7. **The record:** the line "the database restored", with the moment restored to and the name of the instance put aside.
   `console-before-<date>` is deleted on the person's word, once they have seen the board, with a last snapshot as "Removing" takes one.

What a restore does not move back:

- **Who was taken out or erased since the moment.**
  They are in again, by name and with their sessions.
  The instance put aside says who they are, by the ids both know them by: "Whoever was erased since" in [the guide to upgrading](/deploy/upgrading.md#whoever-was-erased-since) has the two questions to ask, before that instance is deleted, and an administrator takes them out and erases them again.
  What was removed of someone outside since is there again too, and neither instance says of whom: the administrator who removed it does it again.
- **The bucket.**
  A file written since the moment stays in it, named by nothing, and what the transcript of an event let go of since is not there again.
- **The secrets.**
  The restored database has the database password it had at the moment, and holds what `AUTH_SECRET` sealed then.
  Where either was replaced since, say so at the plan, before step 2: the console's own secret of then is given beside the one of now, as [the-consoles-own-secret.md](the-consoles-own-secret.md) gives a previous one, and a database password of then is a run of its own before the services start.
- **The machines of the agent accounts.**
  A runner goes on from what the board now says; what its desk kept of work the board no longer holds is the account's supervisor's to look at.

## Removing

Only on request, each step confirmed, in this order, after a last snapshot of the database: the services (`aws ecs update-service --desired-count 0`, then `delete-service`), the cluster; the hostname (`DELETE /zones/<zone>/dns_records/<id>`), the rules (`DELETE /zones/<zone>/rulesets/<ruleset>/rules/<rule>`, the two ids of the record;
a zone-wide always-HTTPS the run turned on is left as it is, since the zone may have come to rely on it) and the tunnel (`DELETE /accounts/<account>/cfd_tunnel/<id>`, after `.../connections` is empty); the database (`modify-db-instance --no-deletion-protection`, then `delete-db-instance --final-db-snapshot-identifier console-final-<date>`);
the bucket, emptied first (`aws s3 rm s3://<bucket> --recursive`, then `delete-bucket`); the parameters; the roles' policies and the roles; the log group; the image repository (`--force`); the security groups; the budget.
The deployment repository stays, with the record of what was removed and the snapshot's name.
