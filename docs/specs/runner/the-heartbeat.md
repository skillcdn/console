# The heartbeat

A page of [the runner's specification](../runner.md).

`PUT /api/v1/agents/me/runner`, every thirty seconds, and at once when the state changes.
For an agent account on the session of its command signed in as itself, which is the runner's one credential: its browser, or a token it made, is `agent.own_command`.
Built on the console's side ([rest/agent-runner.md](../rest/agent-runner.md#the-heartbeat-and-the-stream-of-signals)).
The body:

```json
{
  "state": "running",
  "reason": "started",
  "reasonAt": "2026-11-20T08:31:58.000Z",
  "delivered": 8812,
  "session": "0199c4d8-0000-7000-8000-0000000000a1",
  "machine": { "name": "mac-mini", "os": "macOS 15.1", "user": "mira" },
  "runner": "0.8.0",
  "product": { "driver": "claude", "name": "Claude Code", "version": "2.1.0", "tried": true },
  "offers": { "models": ["opus", "sonnet"], "efforts": ["low", "medium", "high"], "steer": true, "images": true, "resume": true },
  "running": { "model": "opus", "effort": "high" },
  "sources": [{ "name": "slack", "state": "connected", "since": "2026-11-20T08:32:00.000Z" }],
  "usage": [],
  "signIn": null
}
```

- `state` is what the runner says of its agent: `running`, the session open or ready to open; `stopped`, by a supervisor's `stop`; `refused`, the model refused and the agent waits; `failed`, the agent cannot go on and waits, by the reason said beside it.
  `unheard` is the console's word, never the runner's.
- `reason` is one of a short list, never what was said: `started`, `resumed`, `reset`, `completed` (a turn completed after a wait), `was_cut` (its work was cut and is gone on with later) for `running`;
  `stop` for `stopped`; `model_refused` for `refused`; `sign_in`, `start`, `crashed`, `usage_limit`, `cut_again` (cut at work each time it was brought back, [ADR-0321](../../adr/agent-sessions.md)) for `failed`.
- `reasonAt` is when the runner said the reason, by its machine's clock.
  A reason is said anew under a state that stays, a `reset` after a `reset` while the agent runs on, and a heartbeat says the same reason every thirty seconds besides, so nothing else tells the console when it was said.
  The console dates a change of state itself; under a state that stays it keeps this moment, held between the moment the state began and now, and answers it apart from since when the state stands, so that the pages and the command never show a reason beside the state's moment as if it were its own.
- `until` is until when the agent stands so, where the runner knows ([ADR-0150](../../adr/transcript-and-usage.md)): for `usage_limit`, the moment the product says its limit resets, `null` where it names none; for `was_cut`, the moment the runner goes on.
  Left out otherwise; the console keeps what was last said and none while a supervisor's `stop` stands or the runner is not heard from.
- `usage` is what the product last said of what its subscription allows ([ADR-0156](../../adr/transcript-and-usage.md)), a window each, `{ "name", "used", "resetsAt", "near"?, "at" }`:
  the name the driver gives the window (`5-hour`, `weekly`), the share used from 0 to 1 and the moment it resets, `null` each where the product does not say, whether the product itself calls it near its limit, and when the product said so; eight windows at most.
  The runner says what it heard since it started, an empty list where that is nothing, and lets a window go once its reset has passed.
  The console keeps a window until its reset: one the heartbeat names takes the place of the one kept under its name, and one it does not name stands while its reset is to come.
  A name is kept once, and what was said of one product is let go when the runner says another.
  Nothing is asked of the product for it.
- `signIn` is when the product's sign-in ends, where the runner knows, and by whose word ([ADR-0261](../../adr/runner.md)):
  `{ "endsAt", "by" }`, `by` being `product`, the product's own word, or `secret`, the day of the secret the product is handed as its sign-in; `null` where the runner knows none.
- `kept` is what keeps the runner running, as the runner finds of itself when it starts ([ADR-0292](../../adr/runner-service.md)):
  `{ "by", "login" }`, `by` the service's name (`launchd`, `launchd-daemon`, `systemd-user`, `task-scheduler`, or one a console of one's own registered), `null` where none of the command's keeps it, a runner started by hand or by a keeper of one's own say;
  `login` whether what keeps it ends with a login session of its OS account, `true` where a logout ends the runner until the account logs in again, `false` where it outlives every login, `null` where nothing says.
  Left out where the runner cannot tell; the console keeps what the last heartbeat said, none where it said none, and answers it as `runner.kept` of the account ([the service](the-service.md)).
- `load` is what the runner last measured of its machine ([ADR-0293](../../adr/runner-service.md), [ADR-0298](../../adr/runner-service.md)):
  `{ "at", "account": { "processes", "memory", "cpu", "lasting" }, "machine": { "cores", "cpu", "load", "memory", "free", "swap" } }`.
  `at` is when it was measured.
  Of the runner's OS account: how many processes, the memory they hold together in bytes, the work they did since the look before in hundredths of one core,
  that of what began and ended between the two with it ([ADR-0349](../../adr/runner-service.md)), and `lasting`, `{ "count", "memory", "named" }`, its processes that have run for more than a day outside the runner's own tree, with `MAX_RUNNER_LASTING` (20) of them at the most, the largest first, by `{ "name", "memory", "days" }`:
  the program's name alone, on one line of `MAX_RUNNER_PROGRAM_LENGTH` (40) characters at the most, never its arguments.
  Of the machine: its cores, the work all of them did since the look before in hundredths of one core (`cpu`), the load of the last minute, the memory there is and what of it is free to use in bytes, and the swap in use.
  A figure is `null` where the runner's system gives none, `lasting` too.
  Left out until the runner has measured, so by the heartbeat it starts with; the console keeps what was last said while the runner is on the same machine, none once the machine's name is another, and answers it as `runner.load` of the account, its `machine` part to an administrator alone ([a session's life](a-sessions-life.md)).
- `delivered` is the number of the last signal that is delivered, every one before it too, `0` for none ([ADR-0131](../../adr/agent-sessions.md)): the product said it took it, the session's record says it was never read or was let go, or it was the runner's own to act on, a `stop` or a `set` say.
  One handed to a product that has not said it took it is not delivered yet.
- `session` is the open session's id, or `null`.
- `machine`, `runner`, `product`, `offers` and `running` say where it runs, with what, what the product offers to choose from, and what the open session runs with; each a line, bounded.
  `tried` says whether the driver was tried with that version of the product;
  no page and no command shows it as a standing word, and the runner says it on a session's record where something went wrong ([A session's life](a-sessions-life.md), [ADR-0182](../../adr/runner.md)).
  A model or a level of effort is letters, digits and `. _ : [ ] -`, beginning with a letter or a digit, up to 120 characters, and up to 50 of each are offered.
  The runner holds what its product says to that before it says it on: a name in another shape is left out of `offers`, and is `null` in `running`, as a version that is no line is `null`; the runner says in a line how many it left out when it starts.
  One name the console would refuse does not cost the account its heartbeat.

- `sources` says how each wake source the runner keeps beside the console's own stands ([ADR-0144](../../adr/runner.md)): its module's name, `connected`, `waiting` or `failing`, since when, and as `why` a line of the source's own where it does not listen, a secret the store does not hold or the name of what ended it.
  `reason` is the name of why, where it is one of `WAKE_SOURCE_REASONS` ([Wake sources](wake-sources.md)); any other a source gives is left out, and the line is said alone.
  Up to ten.
  A source that listens at several places, of which one can fail alone, says each as `places`, `[{ "name", "state", "reason"? }]`: a host, how it stands and why by the same names, those that take the account no more first, up to twenty.
  The account's other consoles are said so ([Other consoles](other-consoles.md)), so that what one of them refuses is told whatever another does ([notices](../rest/notices.md)).
  A name said twice is told of once, by the graver of the two.
  A `since` from before 1970, where every clock begins, is refused with its heartbeat, and so are such an `until` and an `endsAt` of `signIn`.
  A source that gathers ([ADR-0216](../../adr/messenger.md)) says how that stands too, while it listens, as `gathering`:
  `{ "token", "waiting", "refused", "at" }`, whether the account's store keeps the token the source reads a conversation with, how many conversations hold something that waits to be read, how many could not be read, refused by the messenger or failing, each said as 9999 at most, and when it last gathered or began to, `null` where it has not.
  At Slack a conversation the account left out by its word is in neither count.
  Counts and a moment, never a conversation's name or a word said in one; it is said with the next heartbeat, none of its own, and `console agent <handle>` says it to the account and its supervisors, so that whether gathering runs for an account is read with no look at its machine.
  A source that counts what people outside the console wrote ([ADR-0354](../../adr/messenger.md), [What people outside the console write](messenger-outsiders.md)) says the day's counts too, while it listens, as `outside`:
  `{ "day", "messages", "wakes", "left", "waiting", "most" }`, when the day began, how many messages outsiders wrote, how many wakes they caused, how many were left by the account's word and how many wait to be handed over, each said as 9,999,999 at most, and up to three `{ "writer", "messages" }` of who wrote most, a writer by the id the messenger gives.
  A writer an administrator removed is left out of what is kept for two days ([Erasing a member](../rest/erasing-a-member.md)).
  Counts, a moment and ids, never a name or a word of a message.
  The console keeps what was last said with the runner's row and answers it to the account's supervisors and the account; where the runner says none, none stand.
- `jobs` says the jobs the runner runs by itself ([Jobs](jobs.md), [ADR-0295](../../adr/runner.md)), ten at the most, each as `{ "name", "every", "command", "wake", "ranAt", "ended", "code"?, "since", "skipped" }`: its name; the minutes between two runs;
  its command in a line of 200 characters at the most, the account's secrets out; what it wakes for, `failure`, `output` or `either`; when its last run ended and how, `ok`, `failed`, `timeout` or `unstarted`, `null` each where it has not run;
  the exit code where the run ended by itself; since when what it wakes for holds run after run, `null` while it does not; and how many runs were skipped because the one before was still going, said as 9999 at most.
  Never a word a job wrote.
  Said from the first heartbeat on where the desk names jobs, each as the runner before kept it, and left out where it names none: the console keeps what was last said with the runner's row, none where a heartbeat leaves it out, and answers it to the account's supervisors and the account, so that whether a job runs and since when it fails is read with no look at the machine.

The console answers what the account's settings are and where the record stands:

```json
{ "latest": 8815, "delivered": 8812, "settings": { "model": "opus", "effort": "high" }, "state": "running", "listens": 3, "settingsRevision": 5 }
```

`latest` is the number of the newest signal of the account; `delivered` the most the console was ever told was delivered, and never more than it sent, whatever a runner says, which is where a runner that lost its own count goes on from; `settings` is what a supervisor chose, `null` each where nothing was, and where the product does not offer it any more:
a choice is kept among what the product offers, so one that this heartbeat's `offers` do not list, where they list any, is the product's own again from then on, since a product refuses at every turn a model it does not have, another product's once the desk's driver changed say; `state` is how the console has the agent, which is `stopped` whatever the runner says while a supervisor's `stop` stands;
`listens` is how many times the account said anew where it listens at a messenger ([ADR-0190](../../adr/messenger.md), [Wake sources](wake-sources.md)), by which the runner reads the places again where the number is another than it last read;
`settingsRevision` is how many times the account's settings were said anew ([An agent account's settings](settings.md)), by which the runner asks for them again, and takes them between two turns, where the number is another than the one it runs with.
A console of before 0.9 answers none, and a runner that is answered none asks for none.
`elsewhere`, `true` or left out, says that the account is another runner's, the console's own ([An agent account at the console](at-the-console.md#moving-between-a-machine-and-the-cloud)): nothing this one said was taken, and it stands back.
The console keeps when it last heard from the runner and claims nothing more ([ADR-0020](../../adr/runs-and-reviews.md)).

A change of state is `agent.state_changed` in the workspace's feed, with `login`, `handle`, `state`, `was`, `detail`, the reason, `until` where the runner said a moment, and, for `usage_limit`, `window`, the window the limit stands in,
which the console reads from the windows its product last said ([ADR-0232](../../adr/transcript-and-usage.md));
a runner has the feed told twenty changes of its account's state within an hour at most ([ADR-0132](../../adr/runner.md)), a change beyond that being kept with the account, which its page reads, and told by a later heartbeat once the hour has room, as how the account stands then, with `was` what the feed was told last:
by the supervisor whose `stop` stopped it, by the account for what its runner reported, by nobody for an account the worker found unheard, which it does for one whose runner was last heard from more than five minutes ago, but never for one a supervisor stopped and nobody started since.
