# Records and SQL

A page of [the specification of plugins](../plugins.md), whose words it uses.

## Records

The console keeps a plugin's records in `plugin_records` (id UUIDv7, plugin, collection, project, owner, data, version, created and updated by whom and through what, archived), `plugin_record_versions`, `plugin_record_files` (a file in the blob store, by content hash) and `plugin_links` (a record to a task, a decision, a document, a project, a run, or a record of any plugin;
and the board's items a plugin made, with no record).

- `where` is `{ field: value | { in: [...] } | { gte, gt, lte, lt } | { exists } }` on `indexes` fields, several combined with and; `order` one `indexes` field, ascending or descending, the id as the tie; pages by `limit` (up to 200) and `after` (the cursor the last page returned).
  `search` is the database's text search over the `search` fields, as documents are searched.
  `aggregate` groups by up to two `indexes` fields and counts, sums, takes the least and the most of numeric fields.
- A write checks the schema, bounds the record to 64 KiB and the collection to the plugin's quota, and keeps the version before it where `history` is on; `update` with `baseVersion` is `plugin.conflict` when the record moved on.
  Data that holds U+0000 or half of a character, in a value or a field's name, is refused as `plugin.invalid_args`, since the database keeps neither; any other character of a record is the plugin's, which draws its records itself.
  Of two updates of one record made at once the console takes one and refuses the other the same way, a `baseVersion` named or not, since each is written onto the version it read.
  `archive` is for a record that is over and may be asked for again: it keeps it out of lists, with everything kept of it, until `restore`.
  `remove` is for one that is to be forgotten, a person's who was erased above all ([Events, hooks and jobs](events-hooks-and-jobs.md)): the record goes for good, archived or not, with its versions, its files, its links and the links of other records to it, whichever plugin made them; one that is not there is `plugin.not_found`, as an `update` of it is.
  An `update` that empties a record's fields forgets nothing where `history` is on: the version before stays, and `versions` and the export answer it.
  The bytes of a removed record's files stay in the blob store, named by nothing, as those of a file taken off a record do.
  Nothing else is deleted but by purge, and by a collection's `retention`: every hour the worker removes the records past it the same way, so that a collection of deliveries or log lines never reaches the quota, which counts a record while it is kept.
  It goes by the collections of the version that is on: the records of one a new version no longer has are read by no code of the plugin and removed by nobody until the plugin is purged, so a version that is done with a collection keeps it, with a `retention`, until it is empty.
  It looks at a hundred records at a time in the order they were made, each step a statement within the statement timeout whatever history the records carry, for a minute an hour at most, the rest left to the next hour; each collection is swept apart, and one that fails is a line in the log while the others are swept all the same.
  `GET /api/v1/plugins/<key>` answers what the plugin forgets and when (`keeps`), and the settings page says it, for the administrator who turns it on.
- Who reads a record through the console's generic routes and the bridge: a person with a `read` role of the collection, or a `readOwn` role where the record's `owner` is them; and, where the record is linked to a project, only if they may see the project.
  Plugin code reads its own records whole; what it shows is its own responsibility, `ctx.caller` saying who asks.
- Files: `POST .../files` takes bytes from a person's page or from the command and answers a handle good for an hour, a picture kept without what its camera or its editor wrote beside the image, whoever sent it, the handle's `bytes` those kept, and one that cannot be read to its end refused (`file.unreadable_picture`, `400`;
  [ADR-0263](../../adr/documents-and-files.md)); a command attaches the handle to a record, and the console counts the bytes to the plugin's bound.
  `GET .../files/<id>` is read under the record's rule.
- Export: `GET .../export` is JSON Lines, a line per record, version, link, grant and setting, then the list of the files with their hashes; an administrator's.

## SQL

With `storage:sql` consented to, enabling creates the schema `plugin_<key>` and the login role `plugin_<key>`, grants the role `USAGE` and `CREATE` on that schema, which `PUBLIC` is left nothing on, sets its `search_path` to the schema, its `statement_timeout` to ten seconds and its connection limit to four, which is the role's across every process of the deployment, and gives it its password.
The password is drawn by nobody and kept nowhere:
it is a keyed hash of the role's name (HMAC-SHA-256 under a label of its own), keyed with the password the console's own database address carries, so that every process of a deployment, the `api`, the `worker` and the `migrate` role alike,
arrives at the same one by itself, and a process that provisions takes the role from no other ([ADR-0148](../../adr/plugins.md)).
The statement that gives the role its password carries what the server keeps of one, its salt and its two keys (SCRAM-SHA-256), and never the password, so a server that logs its statements (`log_statement` of `ddl` or more) writes down nothing a login can be made with.
Where the database refuses to make the role or to change it, provisioning is refused (`plugin.unavailable`) in words that name the role and give the database's code and words, and never the statement: enabling is refused so, and a plugin enabled before stays enabled, with those words among its problems and in a `plugin.failed` event.
The plugin's `migrations/*.sql`, in the order of their names, are applied as the plugin's role under the console's migration lock, by the `migrate` role, when an administrator enables the plugin and at every start of a process that finds it enabled, those applied recorded in `plugin_<key>._migrations`.
Where every one is in, the lock is not asked for.
A process that has one to apply and finds the lock held waits ten seconds, and then gives up in words that name the session that holds it (`plugin.unavailable`), told as a refused provisioning is.
The `migrate` role, which serves nobody meanwhile, waits five minutes, and ends there ([Lifecycle](host-and-lifecycle.md#lifecycle)).
The plugins of one start wait once between them: the next one asks once more and gives up at once, so that a start is held up by ten seconds and not by ten for each plugin.
The plugin then answers on the schema it has, and the process tries it again by itself every half a minute, until it gets the lock or finds nothing left to apply, as where the run that held it applied them.
An administrator who enables it again while the lock is still held is refused in those words, and the plugin stays enabled as it was and is tried again all the same.
Where the process's own session that waits for the lock or holds it is ended at the database meanwhile, by whoever keeps it or as it fails over, the migration under way is not committed, its problem says so, and it is tried again the same way.
A process that stops ends the migration it applies, or its wait for the lock, and leaves the rest for the next start; one still at it when its grace is over has every session of a plugin's ended at the database, and the lock let go.
A problem of provisioning leaves the plugin's problems once provisioning goes through, at such a try or as an administrator enables the plugin again; any other than that lock waits for the next start or for that administrator.
`ctx.sql.query` and `transaction` run on a pool of the plugin's role in the parent, and a result is bounded to 10,000 rows and 4 MiB.
What the database sends for one statement, its rows, its notices and the words of its error, is counted as it comes: past twice that its connection is ended, the statement is refused `plugin.too_many`, and the transaction it stood in is over with it.
What the statements of a migration answer is read by nobody: its rows and its notices are dropped as they come, and no migration fails by how many rows a workspace has.
Past 256 MiB for one file, all its statements together, the migration fails all the same, in words that say what to write instead: `perform` in a `do` block for a `select` that is run for what it does.

Between the processes of a deployment the role is one.
Each process provisions the plugins it finds enabled at its start, and the `api` when an administrator enables one: provisioning brings the schema and the role to what they must be, whoever ran it last, and where the database refuses a statement because another process changed the same role, schema or grant at that moment, the one refused goes round again.
A process that provisioned nothing, a `worker` started before the plugin was enabled, uses the role once it sees it as provisioning leaves it: able to sign in, holding no power, a member of no role, with its schema, and using no schema of the console's.
It makes and changes nothing on a statement's way, and until then the plugin's statements are refused there (`plugin.unavailable`).
The processes of a deployment reach the database with one address: a role that answers another password than the one a process arrives at is refused in words that say so (`plugin.unavailable`), which is what a process still on the old password is told of the role's new sessions, between a change of the database's password and its own restart.

Provisioning also gives the console's database user what the role holds (`GRANT "plugin_<key>" TO <the console's user> WITH INHERIT TRUE, SET FALSE`), which whoever made a role may give itself.
Only so may a user that is no superuser end the role's sessions and drop what the role owns; the role is a member of nothing, and the console's user may not become it.
What is in the schema and is the console's user's, as a backup restored without its owners leaves it or a console taken in as a workspace, provisioning gives to the role, which would be refused it: for as long as that takes the console's user may become the role, since a role gives another what is its own only so.
Purge keeps the role from signing in, ends its sessions, another process's among them, drops what it owns (`DROP OWNED`), then the schema with everything in it, and the role.
Where another database of the server holds something of that role, as the board a restore put aside does, the role stays, unable to sign in until the plugin is enabled again.
What a role owns outside its schema, a large object, which any role may make, and the privileges it set for what it makes later, would each keep it from being dropped.

Where a deployment holds several workspaces ([ADR-0372](../../adr/workspaces.md)), the schema is `plugin_<key>` in the workspace's database as here, and the role is another's to make:

- It is named after the workspace's database, `<database>_p_<key>` with `-` written `_`, since a role is the server's and not one database's.
- The control database's role makes it, gives it its password, its settings and its limit of four, and drops it: the workspace's role holds no right to make a role, and asks through a port that names its own workspace alone.
- It is let in to that workspace's database and no other, the control database among those that refuse it, which `admin workspace check` reads back.
- It goes with the workspace: a deletion finds the roles named after the database, whatever the plugins were.
- A workspace whose database is kept at another server has no `storage:sql`, as the control database's role makes nothing there.

The role may use no schema of the console's, `public` (its tables), `drizzle` (the record of its migrations), `transcript` and `feed_order` (the feeds' order), nor another plugin's:
a role that may use a schema can name a table in it, and naming one can hold it up before any right on it is asked for, the board's writes and reads,
its feeds and the console's migrations with it ([ADR-0125](../../adr/live-pages.md), [ADR-0133](../../adr/plugins.md)).
Every role of a new database may use `public` through `PUBLIC`, so provisioning (at enabling, at every boot and in the `migrate` role) first takes from `PUBLIC` whatever it holds on those schemas and says so in the log (`PUBLIC may no longer use these schemas`); from then on every other role of the database uses them only by a grant of its own.
Only a schema's owner may take that from `PUBLIC`: where the console's user does not own `public`, provisioning is refused (`plugin.unavailable`) with nothing made, in words that give the statement the database's owner runs once, `GRANT USAGE, CREATE ON SCHEMA "public" TO "<the console's user>"; REVOKE ALL ON SCHEMA "public" FROM PUBLIC;`.
Enabling the plugin is refused so, and a plugin enabled before is held failed at the next boot with those words as its problem, its statements refused.
A right on those schemas given to the plugin's role by name is taken back, and refused the same way where the console's user may not: the role is then kept from signing in (`NOLOGIN`) and its sessions are ended, so that its statements are refused in every process of the deployment until it is provisioned again.
A role the plugin's was made a member of is taken from it the same way, and refused the same way where the console's user may not (`REVOKE "<role>" FROM "plugin_<key>";`, by the database's owner): a plugin's role is a member of none.
Provisioning lets the role sign in with its last statement, once it is seen to be fit, so that a role shut after a refusal is not opened again by the start of a process that will refuse it too.

A statement of `ctx.sql` is one statement: it is sent with its parameters whether it has any or not, so the server takes a text that holds several for none of them and runs nothing of it (`plugin.invalid_args`); a migration's file is the one text that holds several.
A connection goes back to the role's pool as a new one would be (`DISCARD ALL`), after a statement and after a transaction: what a statement set for its session, its timeout among it, is the role's own again, and what it took for its session, an advisory lock, a temporary table, a listen, is let go.
A connection that cannot be reset, inside a transaction a statement opened and left, is ended.

A transaction answers the plugin that opened it: its name comes from the plugin's own thread, and one another plugin opened is not found (`plugin.not_found`), as one that never was.
A commit or a rollback ends it for its plugin at once: it takes no statement and no second end from then on (`plugin.not_found`), and it stays under its minute until the database answered, since a commit waits behind whatever statement of the transaction still runs, which its plugin may have sent and not waited for.
A transaction its plugin does not end is ended after a minute.
Where it runs nothing, it is rolled back and its connection kept.
Where a statement of it is with the database, which may have set itself any timeout, a rollback would wait behind that statement: the session is ended at the server instead, which rolls back and lets go of every lock at once, and the statement is refused (`plugin.timeout`).
A transaction is ended the same way when its process stops or its plugin is purged (`plugin.unavailable`).

The role's four connections are the deployment's, and each process may open as many; where it holds several workspaces they are the plugin's in one of them, beside the workspace's own limit.
A process gives a session back two seconds after it is done with it, so that the statements of one command share a session and a process that is only done with its sessions keeps no other from them.
A statement that finds every one taken, which the server says of any process's, waits for one, some five seconds in all, and is then refused (`plugin.unavailable`) in words that say every connection of the plugin's role is taken, and not in the database's, which name the role's limit; a transaction holds its connection until it ends, so four open at once leave none.

A migration is the plugin's own text, may set itself any timeout, and runs under the lock every migration of the console's waits for.
One that runs past the time a step of a plugin's life has, ten minutes, is ended at the server as a transaction past its time is: what it changed is rolled back, the lock goes on to the next, the migrations before it stand, and the plugin is held failed (`plugin.timeout`, `the migration <name> ran past its time`).

What the role can still do beyond its schema, since no right keeps a role that may sign in from it, and what bounds each:

- **Take an advisory lock by number**: the one the migrations run under, the ones a transcript's writes take, and the ones the console tries before a plugin's hooks and jobs, which pass over a round where theirs is held.
  A lock is held no longer than the statement that took it, or the transaction of `ctx.sql` it was taken in, since the connection is reset when either ends.
  That is ten seconds a statement by the role's own setting, and a minute for a transaction, whatever timeout a statement in it set for itself: at the minute its session is ended with the statement it runs.
  The role has four connections, and whoever holds a lock is seen in `pg_locks` beside `pg_stat_activity`, whose `application_name` is `console-plugin_<key>`.
  The feeds' order is not held this way for that reason ([ADR-0125](../../adr/live-pages.md)).
- **Notify a channel the console listens on.**
  A notification there says only that something may be new, and whoever hears it reads from where they stood: one from a plugin costs a read that finds nothing.
- **Read the catalogue**, which names the console's tables and says how many rows each is thought to hold, and never a row of them; and call a catalogue function that takes an object's number, which holds that object's lock for the length of the call and conflicts with no read or write of the board's.
- **Keep whoever connects to a database of the server waiting**, the console's own among them.
  Any role may ask for the lock on a database it names: a setting of its own there, changed in a transaction, holds it, and a statement that would drop the database waits for it, and is refused only once it has it.
  Nobody new connects to that database while the drop waits, and connections that are open go on: ten seconds each time, which is what a statement outside a transaction has.
- **Make a temporary table**, which the database lets every role do: it goes when its connection is reset.

None of them reads or changes anything of the console's.
A plugin is code an administrator built into the image and consented to; what would end these too is a database of the plugin's own, which nothing has asked for.

What the deployment must allow: the console's database user holds `CREATEROLE`, owns the database or the schema `public`, and is the same user with the same password in every role of the image, in an address that carries the user and the password before the host and neither among its parameters ([deploy/README.md](../../../deploy/README.md#plugins-in-the-image)).
Without `CREATEROLE`, or with an address that carries no password or names a user or a password as a parameter, `GET /api/v1/plugins` says `storage:sql` is unavailable in this deployment, and a plugin that declares it cannot be enabled (`plugin.unavailable`).
