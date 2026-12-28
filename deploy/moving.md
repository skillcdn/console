# Moving a console

For whoever operates a deployment that holds several workspaces ([README.md](README.md#several-workspaces)), and for whoever leaves one ([ADR-0370](../docs/adr/workspaces.md)).
Whoever works in a workspace can take all of it along, and the rows, the files, the people signed in, the tokens and what was sealed go on working where it runs next.

## A workspace becomes a console of its own

The operator makes the copy, and whoever takes the workspace along starts a console on it: the image on one machine, as here, or on a platform with the platform's tools, in the same order.
`acme` stands for the workspace's short name.

### What the operator hands over

1. **Keep it unchanged**, so that nothing is written after its copy: `admin workspace suspend acme`.
   Whoever is in it reads on; its agent accounts wait.
2. **Ask what of it is where**, with a file for its secret:

   ```sh
   mkdir -m 700 out
   docker run --rm --env-file .env --user "$(id -u)" -v "$PWD/out:/out" skillcdn-console admin workspace export acme --to /out/console-backup-acme.env
   ```

   It names the workspace's database and where its files are, and writes the secret what it keeps sealed opens under to the file, which must not be there yet.
   The secret is said nowhere else, and is refused while a rotation of it lasts.
3. **Copy its database** with the command it says, as a superuser of the server, in a shell whose files their owner alone reads (`umask 077`):

   ```sh
   pg_dump --format=custom --no-owner --no-privileges --dbname=cw_0123456789abcdef > console-backup-acme.dump
   ```

   A managed server has no superuser to sign in as.
   Its first user, the one that made the control database's, lends itself the workspace's role for the length of the copy and gives it back:

   ```sql
   GRANT console_control TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
   SET ROLE console_control;
   GRANT cw_0123456789abcdef TO <that user> WITH INHERIT TRUE, SET TRUE;
   -- pg_dump, signed in as that user, and then:
   REVOKE cw_0123456789abcdef FROM <that user>;
   ```

   Until it is given back the workspace is not held apart, `admin workspace check` says so, and the console serves it to nobody new.
4. **Copy its files**: where the deployment keeps no bucket they are rows of that database and copied with it; otherwise every object under the prefix the second step named, by the store's own means, each under the rest of its key.
5. **Hand over the three**, the file of the secret apart from the copy of the database: who holds both opens everything that was sealed.

### What whoever takes it along does

On the smallest install ([README.md](README.md#the-smallest-install-and-a-closed-network)), in the directory that holds `compose.yaml`:

1. **Install a console** of the release the workspace ran on, or a newer one, and set up signing in with a provider's app of your own ([Signing in](README.md#signing-in)).
   Who is in the workspace is written down in it, by their accounts at the provider, and signs in with the same ones.
   Where the files are objects, put them in a bucket of your own under a prefix, and name both in the settings ([The bucket](README.md#the-bucket)).
   `WORKSPACE_NAME` is what the board is called from now on.
2. **Restore the copy** in place of the empty board the installation made, with nobody's ownership in it:

   ```sh
   docker compose stop api
   docker compose exec -T postgres psql -U console -d postgres -c 'ALTER DATABASE console RENAME TO console_before'
   docker compose exec -T postgres createdb -U console -T template0 console
   docker compose exec -T postgres pg_restore -U console -d console --no-owner --no-privileges --exit-on-error < console-backup-acme.dump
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
   Then remove the empty board, `docker compose exec -T postgres dropdb -U console console_before`, and the three files.

At the address the workspace had, everybody stays signed in, and the commands and the runners go on without being told.
At another, people sign in again; a token goes on working, and a command or a runner is connected to the new address.

### Afterwards, at the deployment

Say the workspace deleted, `admin workspace delete acme --confirm acme`, once whoever took it along has seen that all of it is there; it is not undone ([README.md](README.md#several-workspaces)).
One that stays is served again with `admin workspace resume acme`, and its secret, which somebody else now holds, is turned ([README.md](README.md#several-workspaces), `admin workspace rotate`).

### What a copy does not hold

- **The operator's record** of what was done to the workspace, and the settings the operator keeps for the whole deployment, the provider's app among them.
- **What was sealed**, without the file of its secret: the pack tokens, the agent accounts' secrets and the secrets offered to them are in the copy, and open under that secret alone.
  A console started without it answers as before, and each value is entered again by whoever holds it.
- **What is written after it**, which is why the workspace is suspended first.
