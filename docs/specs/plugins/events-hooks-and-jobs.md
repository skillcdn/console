# Events, hooks and jobs

A page of [the specification of plugins](../plugins.md), whose words it uses.

- New kinds of the console's events: `plugin.enabled`, `plugin.disabled`, `plugin.configured`, `plugin.granted`, `plugin.revoked`, `plugin.upgraded`, `plugin.command`, `plugin.failed`, `plugin.recovered`, `plugin.notified`, `plugin.purged`.
  `events.plugin` names the plugin on every event a plugin caused, its own kinds and the board's.
  `plugin.configured` names the fields that changed and, for a secret, its `source`: `administrator`, or the host of the answer the console sealed it from.
  `plugin.notified` says that members were told of a notice of the plugin's, which one and how many, and names none of them ([Notices](notices.md)).
  `plugin.failed` says what went wrong in `problem` and, where the plugin was ended, why in `ended` and in which job or hook in `during` ([The host](host-and-lifecycle.md)).
  `plugin.recovered` follows a `plugin.failed` that said why the plugin could not run, its module or its schema, once nothing keeps it from that any more.
  `plugin.granted` and `plugin.revoked` name a `grantee` where the role went to a plugin.
  An event a plugin caused for a person names the person as its actor and that plugin as `via`, beside `plugin` ([ADR-0072](../../adr/plugin-permissions.md)).
  `plugin.command` records the plugin, the command, the arguments (the secret ones as `[hidden]`), the outcome (`ok`, `refused` with its code, `waiting`, `failed`), the duration and the caller's run.
  They are in the board project's feed where there is one, and always at `GET /api/v1/plugins/<key>/events`, for whoever may read them there ([REST](rest-and-command.md#rest)).
- A plugin's own events (`ctx.events.emit`, the kind named as a `key`, the data JSON up to 16 KiB) go to `plugin_events` (plugin, kind, data, at; 100,000 kept, for ninety days, the janitor sweeping the rest), reach the frames of that plugin that subscribed, read at `GET .../plugin-events?after=&limit=` by its role holders, and the hooks of plugins with `events:plugins` on `plugin:<key>:<kind>`.
  Data that holds U+0000 or half of a character, which the database does not keep, is `plugin.invalid_args`.
  They are not the board's feed.
- Hooks run in the `worker` role's host.
  A dispatcher reads the console's events and `plugin_events` from a cursor per plugin (`plugin_cursors`, begun at the end of both streams when the plugin is enabled for the first time, so that it is not told of everything that ever happened), each plugin under an advisory lock of its own, so that one process dispatches to a plugin at a time and two processes to two plugins at once.
  The lock is held by a transaction the server lets idle for as long as a pass may take on the plugin, its time, the hook begun last and a minute more, in place of the thirty seconds an idle transaction has otherwise, and it is taken with two keys, which no job's lock of one key can be.
  A process delivers to a few plugins side by side, a quarter as many as it has database connections, at least one and four at most (one at a time in the `worker` role, whose pool has four), since each holds a connection for its lock and takes more for its queries and its hook's calls on `ctx`:
  a plugin whose hook waits on a slow service, or waits out its backoff, holds up no plugin delivered to beside it, and the pool keeps room for the rest, the API's requests where the `api` role carries the worker.
  A plugin that has had twenty seconds of a pass leaves the rest of its events to the next.
  It delivers each event to the handler that named its kind; a console event is delivered for the plugin's board project, the projects it is on, the items it made and what it caused, and, for a plugin with `people:read:all`, the workspace's people events (`person.*`), teams' events (`team.*`) and agent accounts' events (`agent.*`:
  how one stands now, `agent.state_changed`, [ADR-0085](../../adr/agent-sessions.md), and what became of a move of it, `agent.move_changed`, [ADR-0412](../../adr/agent-accounts.md)),
  with the kind, the ids and the time, and the content and the actor with `board:read`, or with `people:read:all` for a people event, since the directory is its to read.
  A plugin with `notifications:read` hears, besides, the events of no project that members are told of, `plugin.notified`, `workspace.notified` and `workspace.notes_waiting`, with whom the console told ([Capabilities](capabilities.md)), so that a messenger's plugin can carry them.
  With both, `agent.state_changed` and `agent.move_changed` carry what they tell as `workspace.notified` does, put into words (`data.notice`, [what the feed tells of an agent account](../rest/notices.md#what-the-feed-tells-of-an-agent-account)).
  It hears `workspace.directory_changed` and `workspace.bound_near` too, which tell nobody by themselves; the people's and the agent accounts' events reach it by `people:read:all` alone.
  One people event reaches every plugin that names it, whatever else the plugin may read: `console:person.erased`, when a member is erased ([ADR-0353](../../adr/workspace.md)), with `data.personId` and no name; it comes as the erasure begins, and not when it was asked for, seven days before.
  A plugin that keeps data of a person removes it then, by that id: the console reaches none of a plugin's tables, and the member is found by no read afterwards.
  Records go with `remove`, archived ones asked for too, page after page until none is left ([Records and SQL](records-and-sql.md#records)):

  ```js
  "console:person.erased": async (ctx, event) => {
    const where = { personId: event.data.personId };
    let theirs;
    do {
      theirs = await ctx.records(notes).list({ where, archived: true });
      for (const { id } of theirs.items) await ctx.records(notes).remove(id);
    } while (theirs.after !== null);
  },
  ```

  Delivery is at least once and in order: a handler that fails is retried five times with doubling backoff, then the event is skipped with a `plugin.failed` event; a handler has thirty seconds.
  A try in which the console itself could not make the event ready, or could not call the hook, counts as a try the hook failed, so that an event it can never deliver is skipped the same way and does not hold the plugin at it.
  A plugin that is enabled again is told of the members erased while it was off, in their order and with the tries of any delivery, before anything that follows, and of nothing else that passed meanwhile; one enabled for the first time is told of none.
  What follows begins with its own enabling, which a hook on `console:plugin.enabled` hears; a change still under way at that moment and numbered before it counts as passed, unless it is an erasure.
  Where its hook fails at such an event five times, that member's data stays with the plugin: the `plugin.failed` event names the hook and the event, among the plugin's events on its page in the settings, for an administrator to see to.
  An event waits, with no try counted, while the plugin's module is not loaded ([The host](host-and-lifecycle.md#the-host)): nobody was asked to handle it.
  Each stream is read no further than its settled end, the highest number below which no change is still under way ([ADR-0125](../../adr/live-pages.md)), and a cursor begins there: an event numbered before another and committed after it is delivered once it is there, in the order of the numbers, and never passed over.
  A cursor that begins while a change is under way begins at the settled end the process knew before: a plugin enabled at such a moment may hear of what was committed just before it was enabled, its own enabling among it, and never of less than what followed.
  Every delivery carries the event's `id` and the `attempt`, 1 the first time, so that a hook keeps from acting twice by the id alone, where before it had to make a key of the kind, the record and the time.
  A hook told to come back later by the service it called, a rate limit or an outage, says so with `retryAfterMs` in the data of its refusal (`throw new PluginError("rate_limited", message, { retryAfterMs })`), and the next try waits that long, within an hour, in place of the backoff; the try still counts.
- Jobs run in the `worker` role's host, with the `jobs` capability, each under an advisory lock, never two at once nor twice for one time it was due, its row read again under the lock, the lock held by a transaction the server lets idle for the job's five minutes and a minute more, in place of the thirty seconds an idle transaction has otherwise;
  `plugin_jobs` keeps the last run, its outcome and the next time, the first run one period after the scheduler first sees the job, a job without `at` due next a period after the time it was due, however long its run took, and the periods the console was away for skipped, not run one after another,
  `at` read in the workspace's time zone, one moment of a day: just past an hour the clock skips that night, and one of the two where it says the hour twice;
  a failed job is a `plugin.failed` event, at most one an hour per job, and a line in the log every time.
  A job has five minutes.
  The jobs are seen ([ADR-0128](../../adr/plugins.md)): `plugin_jobs` keeps since when a job has failed, run after run, its first failure after it went well, cleared when it goes well again;
  `GET /api/v1/plugins/<key>` answers each job the module declares with how often it runs, its last run and outcome, its next time and that moment (`jobs`), and a job that failed twice running is a problem of its plugin, `the job <name> has failed since <moment>`, among `problems` on both routes until its next run goes well, for whoever lists the plugins and on the settings pages.
  The problem says where the reason is, the `plugin.failed` event among the plugin's events, and never the reason itself, which is what the plugin's code said about a project's work;
  that event is written in the plugin's board project where it has one, so a reader the project is closed to is told that the reason is in that project and that a member of it or an administrator reads it, in place of being sent to an event they may not read.
  One failure is not said there: a host away for a moment fails a run and the next goes well.
  A job the code no longer declares, and a plugin that is not enabled with `jobs`, have no such problem, and no next time.
- What a console event tells a hook with `board:read` is its `data` as the feed has it ([rest/events-and-notifications.md](../rest/events-and-notifications.md)), beside the ids of what it is about (`taskId`, `decisionId`, `runId`, `documentId`, `goalId`), so that a plugin that tells of an event elsewhere says what happened without sending its reader to the console.
  A `task.moved` that the end of a run made names the run (`runId`), and where it put the task up for review and the run ended with words, their first words (`excerpt`), as a move out of review carries the first words of its verdict; `ctx.console.runs.get(runId)` answers the words whole (`summary`).
  A move a person made by hand names no run and quotes nothing.
  A `task.commented` names its comment (`commentId`), and so does the `task.moved` of a verdict given with words, whose words are that comment: `ctx.console.comments.get(commentId)` answers it whole, where `excerpt` is its first line with the marks taken out ([ADR-0251](../../adr/plugin-permissions.md)).
  Either names whom the words name, by their ids, as `mentioned` ([ADR-0338](../../adr/decisions-and-notifications.md)), and the comment read by its id says them as `mentions`.
  A `task.updated` says what changed, beside the names in `fields` ([ADR-0257](../../adr/board.md)): `changes` holds `{ from, to }` for each short field (`title`, `priority`, `startsOn`, `dueOn`, `category` by key, `goalId`, `parentId`, `reviewer` by the member's id;
  `null` for none), `{ added, removed }` of ids for `workers`, and for `body` the lines that changed as a unified diff (`diff`), with how many were put in and taken out (`added`, `removed`) and `cut: true` where the bound, `MAX_BODY_DIFF_LENGTH` characters, cut it.
  They are the values of that change, read where it was made, where `ctx.console.tasks.get` answers the task as it is now.
  The diff is what a person wrote: shown as text, in a block of code, never as markup.
- `WORKER_IN_PROCESS` puts hooks and jobs in the `api` role's host.
