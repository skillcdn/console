# Moving a console

For whoever operates a deployment that holds several workspaces ([workspaces.md](workspaces.md)), for whoever leaves one, and for whoever brings a console of their own ([ADR-0370](../docs/adr/workspaces.md)).
Either way everything goes along: the rows, the files, the people signed in, the tokens and what was sealed go on working where it runs next.

## A workspace becomes a console of its own

The operator makes the copy, and whoever takes the workspace along starts a console on it: the image on one machine, as here, or on a platform with the platform's tools, in the same order.
`acme` stands for the workspace's short name.

### What the operator hands over

1. **Keep it unchanged**, so that nothing is written after its copy: `admin workspace suspend acme`, and wait two minutes, within which every process has heard of it and has ended what an agent account was at here.
   Whoever is in it reads on; its agent accounts wait.
   An erasure of a member that was begun goes on there all the same, and in the copy too, from where the copy has it.
   One that waits its seven days is not begun there as long as the workspace is suspended; the copy has it by the day it had, and a console that finds that day more than an hour past waits one day more, once.
   Only the files of a bucket wait for the end of one that was begun, since it takes some away: the next step says whether one goes on.
   A copy has every date as it stands, and knows nothing of a time in which nobody was served.
   One that has been suspended or closed for longer is therefore served again first, `admin workspace resume acme`, which takes that time out of its dates ([workspaces.md](workspaces.md)), and suspended anew.
   Copied as it stands, its people sign in again at the copy, its open runs are ended, and an erasure that waited begins a day after the copy's console finds it.
2. **Ask what of it is where**, with a file for its secret:

   ```sh
   mkdir -m 700 out
   docker run --rm --env-file .env --user "$(id -u)" -v "$PWD/out:/out" skillcdn-console admin workspace export acme --to /out/console-backup-acme.env
   ```

   It names the workspace's database, and writes the secret what it keeps sealed opens under to the file, which must not be there yet.
   The secret is said nowhere else, and is refused while a rotation of it lasts.
   Where the deployment keeps files in a bucket, it writes which of its objects are the workspace's beside that file, to `console-backup-acme.env.keys`, one key to a line.
   Where a plugin keeps its rows under row security, which a copy or its restore stops at, it says the statements to run before the copy, and those to run on what is restored.
   Where the erasure of a member goes on in it, it says so: wait, and say the same words to another file until they no longer do, and go on with that one.
3. **Copy its database** as a role made for that alone.
   What was left in a database may run for whoever opens a session in it, so that nobody opens this one with more rights than the workspace's own role has: no superuser, and not the server's first user.
   As the server's first user, connected to any database but the workspace's:

   ```sql
   CREATE ROLE acme_copy LOGIN PASSWORD '<password>';
   GRANT console_control TO CURRENT_USER WITH INHERIT FALSE, SET TRUE;
   SET ROLE console_control;
   GRANT cw_0123456789abcdef TO acme_copy WITH INHERIT TRUE, SET FALSE;
   RESET ROLE;
   REVOKE console_control FROM CURRENT_USER;
   ```

   Where the second step said statements to run before the copy, run them now as it said them, as that role in the workspace's database, for instance:

   ```sh
   psql --set=ON_ERROR_STOP=1 --username=acme_copy --dbname=cw_0123456789abcdef <<'END'
   alter policy own on plugin_notes.pages to public;
   alter table plugin_notes.pages no force row level security;
   END
   ```

   They carry names a plugin chose, which end nothing there; in an argument of the command, between quotes, one could.
   The workspace works on with them, since nobody but its own roles comes to those tables.
   Then the command it says, in a shell whose files their owner alone reads (`umask 077`):

   ```sh
   pg_dump --format=custom --no-owner --no-privileges --username=acme_copy --dbname=cw_0123456789abcdef > console-backup-acme.dump
   ```

   Where the workspace stays, the statements for what is restored are run here too, as the same role and the same way.
   Until they were, each later export says them again.
   And at once, as the first user again: `DROP ROLE acme_copy;`.
   Until it is dropped the workspace is not held apart from that role: `admin workspace check` says so, the console serves this one to nobody new, and no other is made.
4. **Copy its files**: where the deployment keeps no bucket they are rows of that database and copied with it.
   Otherwise copy the objects the list of the second step names, by the store's own means, each under the rest of its key after the prefix the words said.
   Copy no other, and never everything under that prefix: it may be the deployment's own, as it is for a console that was taken in, and then every other workspace's files are under it.
   An object the list names and the store no longer has, where an erasure went on after the list was written, is one the erasure took away, and no loss: the copy of the database names it still, and an erasure goes on there too.
   One that is not there and no erasure went on was lost before.
5. **Hand over the three**, the file of the secret apart from the copy of the database: who holds both opens everything that was sealed.
   The statements for what is restored go along, where there are any.

### What whoever takes it along does

On the smallest install ([README.md](README.md#the-smallest-install-and-a-closed-network)), in the directory that holds `compose.yaml`:

1. **Install a console** of the release the workspace ran on, or a newer one, and set up signing in with a provider's app of your own ([Signing in](README.md#signing-in)).
   Who is in the workspace is written down in it, by their accounts at the provider, and signs in with the same ones.
   Where the files are objects, put them in a bucket of your own under a prefix, and name both in the settings ([The bucket](README.md#the-bucket)).
   `WORKSPACE_NAME` is what the board is called from now on.
2. **Restore the copy** beside the empty board the installation made, in whose place it comes, and leave the console stopped until it has the secret:

   ```sh
   ./restore.sh --no-start --copy console-backup-acme.dump
   ```

   The board that was live is kept, as after every restore ([upgrading.md](upgrading.md#restoring-a-backup)), and all of the copy belongs to this console, whichever role it was read as.
   A plugin goes on with what it kept once your image carries it ([Plugins in the image](README.md#plugins-in-the-image)): one with a schema of its own is given what the copy holds of it as the console starts.
   Where statements for what is restored came along, run them now, on standard input as here:

   ```sh
   docker compose exec -T postgres psql -U console -d console -v ON_ERROR_STOP=1 <<'END'
   alter table plugin_notes.pages force row level security;
   END
   ```

3. **Give the console the workspace's secret** as the one before its own, and seal everything again under its own:

   ```sh
   cat console-backup-acme.env >> .env
   ./install.sh
   docker compose run --rm migrate migrate reseal
   ```

   The step ends with `left` at `0` ([Rotating the secret](README.md#rotating-the-secret)).
4. **Take the line out** of `.env` again, `AUTH_SECRET_PREVIOUS`, and run `./install.sh` once more.
   The secret that came along opens nothing of this console any more.
5. **See that it is all there** before anything is removed: a person signs in and finds their work, a file opens, an agent account reads a secret of its own.
   Then remove the empty board, with the command step 2 ended with, and the three files.

At the address the workspace had, everybody stays signed in, and the commands and the runners go on without being told.
At another, people sign in again; a token goes on working, and a command or a runner is connected to the new address.
An agent account that ran at the console itself goes on once this one runs a `runner` too ([Agent accounts at the console](README.md#agent-accounts-at-the-console)), and waits until then.

### Afterwards, at the deployment

Close the workspace, `admin workspace close acme`, once whoever took it along has seen that all of it is there: it is opened by nobody, and all of it is kept.
Thirty days later say it deleted, `admin workspace delete acme --confirm acme`, or with `--now` at once, where they ask for that; it is not undone ([workspaces.md](workspaces.md)).
One that stays is served again with `admin workspace resume acme`, and its secret, which somebody else now holds, is turned ([workspaces.md](workspaces.md), `admin workspace rotate`).

### What a copy does not hold

- **The operator's record** of what was done to the workspace, and the settings the operator keeps for the whole deployment, the provider's app among them.
- **What was sealed**, without the file of its secret: the pack tokens, the plugins' secrets, the agent accounts' secrets, the secrets offered to them and the sign-ins to the products they work with at the console are in the copy, and open under that secret alone.
  A console started without it answers as before, and each value is entered again by whoever holds it: a plugin's by an administrator, on the plugin's page, and until then what the plugin asks of a service with it is refused.
- **What is written after it**, which is why the workspace is suspended first.
- **Who was taken out or erased after it, and what was removed of someone outside.** They are in the copy as they were, and are taken out and erased there again, as on a board that was restored; the same goes for the words of someone outside ([upgrading.md](upgrading.md#whoever-was-erased-since)).

## A console of its own becomes a workspace

A single console is taken in where its database is: at the PostgreSQL server of the deployment's control database.
Nothing is copied. Its database becomes the workspace's, its files stay where they lie, and at the address it had everybody stays signed in, and the commands and the runners go on without being told.
An agent account that ran at the console itself goes on where the deployment runs a `runner` ([Agent accounts at the console](README.md#agent-accounts-at-the-console)), and waits where it runs none.
Both run the same version first, since a console behind the deployment's schema, or ahead of it, is refused.

### A copy under a plain role

What was left in a console's database, by whoever ran it, may run for whoever opens a session there.
So the adoption opens one as the role that owns the database and as nobody else, and only where that role is a plain one: no superuser, none that may make roles, pass row security or replicate, and no member of one that does.
The deployment's own role opens none, and neither do you.

Where the console's role is a plain one and its database is at the deployment's server already, go on to the steps.
Make a copy under a role of its own where either is not so:

- **Its database is at another server.**
- **Its role is a superuser**, as on the smallest install, whose `compose.yaml` gives PostgreSQL one user for everything.
- **Its role may make roles**, as a console's with plugins that keep tables may.
  At the deployment's server already, it can lose that instead: `ALTER ROLE <that role> NOCREATEROLE;`, and gets it back where the adoption is given up.

Restore a backup of it, the one [upgrading.md](upgrading.md) takes, into a database of its own at the deployment's server.
As the server's first user:

```sql
CREATE ROLE acme_before LOGIN PASSWORD '<password>';
GRANT acme_before TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
CREATE DATABASE acme_before OWNER acme_before;
REVOKE acme_before FROM CURRENT_USER;
```

A plugin's row policies may name the role it works by, and where the deployment's server has none of that name the restore stops: `role "plugin_notes" does not exist`.
The console's own database says which roles those are, on the smallest install so:

```sh
docker compose exec -T postgres psql -U console -d console -At <<'END'
select distinct format('CREATE ROLE %I NOLOGIN;', rolname) from pg_policy join pg_roles on pg_roles.oid = any(polroles) order by 1;
END
```

Run what it answers, if anything, as the first user of the deployment's server; a role that is there already stays as it is.
The adoption turns those policies to the role the plugin works by there, and each role you made for them is dropped once the workspace answers.

A backup taken as a plain role stops at a table whose row security holds for its owner too: `query would be affected by row-level security policy for table "pages"`.
Run `ALTER TABLE plugin_notes.pages NO FORCE ROW LEVEL SECURITY;` as that role before the backup, and the same with `FORCE` in the restored copy.

Then, as `acme_before` itself, so that restoring it runs with no more than that role holds either:

```sh
pg_restore --exit-on-error --no-owner --no-privileges --dbname='postgres://acme_before:<password>@<server>/acme_before' < console-backup-acme.dump
```

`--no-owner` gives everything in it to that role, a plugin's tables too.
Then go on with that database: the console stays stopped from its backup on, or what is written after it is not in the copy, who was erased after it among it ([upgrading.md](upgrading.md#whoever-was-erased-since)).

### The steps

1. **Stop the console**, its `api`, its `worker` and its `runner`, and [back it up](upgrading.md): a database somebody is in is refused, and going back is by the backup.
2. **Write what opens it to a file** its owner alone reads, for this one run: the address of its database, signed in as the plain role that owns it, and the `AUTH_SECRET` it ran with.

   ```sh
   umask 077
   cat > adopt.env <<'END'
   ADOPT_DATABASE_URL=postgres://acme_before:<password>@<server>/acme_before
   ADOPT_AUTH_SECRET=<the console's AUTH_SECRET>
   END
   ```

3. **Take it in** under the host its people have reached it at:

   ```sh
   docker run --rm --env-file .env --env-file adopt.env skillcdn-console admin workspace adopt acme --host console.acme.example
   ```

   Everything that can refuse it is read before anything is changed, and each refusal says what to do.
   One is usual: nobody but the server's first user may hand a database to another role, and the words then say the statement that user runs, and the one that takes it back at the end.
   `admin workspace check` names what was lent until it is taken back.
   With files in a bucket, the deployment uses the same one, and `--files` says the console's `S3_KEY_PREFIX` where it is not the deployment's own.
   Every file the console names is looked for there, and how many are not is said by what they are.
   Files that lie in another bucket are copied into the deployment's before this step, by the store's own means: every object under the console's prefix, to the same rest of its key under a prefix of their own that begins with the deployment's, which `--files` then says.
   `--missing <n>` is for files that were lost before, and for no others: they stay lost.
4. **Say the same words again** where it stopped at a step: it goes on from there, and the workspace is served to nobody until all of it holds.
   The secret is held to everything sealed each time while the console is as it was: where it ran on meanwhile and its secret was turned, `adopt.env` has the one it has now, and `--unopened <n>` says what was lost before.
   Once the console is handed over it is taken with that one, and a run that is given another is refused: where the first was wrong, go back as below, and what was sealed is not lost.
   While nothing of the console was touched yet, `admin workspace delete acme --confirm acme` gives the adoption up, and the console runs on as it did; the words say so for as long as that is true.
   To go back after that, its database must have the workspace's name, which every stop from its `schema` on has behind it: stopped there, run nothing more of it; stopped before, say the words again, which may take it to its end.
   Then restore the backup of the first step into a database of its own and start the console on that one, and take the half adoption away with the same command.
   It takes the workspace's database and leaves the console's files in the bucket where they lie, says under which prefix that is, and the deployment looks for them there no more.
   **Once the words say that it is taken in, its files are the workspace's own, and that command deletes them from the bucket with it**: copy every object under the console's prefix to another prefix first, to the same rest of its key, and start the console that is put back on that one (`S3_KEY_PREFIX`).
5. **Send the host to the deployment**, see that it is all there, a person's work, a file, an agent account's secret, and remove `adopt.env` and what is left of the single console: its containers, and the roles the words name at the end.

### What an adoption changes

- **Whose it is.** The database is the deployment's and closed to every role but the workspace's own, which owns everything in it.
  Whatever anybody was granted there before, or was to be granted on what is made later, is granted no more, and the address the console signed in with opens nothing.
- **What it is called.** `--name`, or what its board is called where you give none.
  The name the console was configured with (`WORKSPACE_NAME`) does not undo another an administrator gave it since: the words then say which stands.
- **Its secret.** What it keeps sealed is sealed again under a secret drawn for the workspace, and the one it came with is kept no more.
  Nobody is signed out by that, and nothing has to be entered again.
- **Who is let in.** A workspace reads no `GITHUB_ORG`, no `GOOGLE_WORKSPACE_DOMAIN` and no `ADMINS`: everybody who is in stays in, listed as members are, and whoever the organization or the domain would have let in later is let in by an administrator, on the People page.
- **Its plugins** are those the deployment's image carries ([Plugins in the image](README.md#plugins-in-the-image)): one that was on goes on with what it kept where the image has it.
  A row policy that named the role a plugin worked by names the one it works by now.
  What the others keep stays in the workspace's database, and goes along where it leaves again.
- **Its other settings** are the deployment's from then on: the provider's app, the bounds, the address of the skills.
