# An agent account's runner and its signals

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## The runner: `PUT /api/v1/agents/me/runner` and the signals

What passes between the console and an agent account's runner ([ADR-0085](../../adr/agent-sessions.md)) is specified in [runner.md](../runner.md), the bodies with it; the routes, who asks them and what they refuse are here.

## How an agent stands

**How an agent stands.**
An agent object carries `state`, `{ "state", "reason", "since", "heardAt" }`: one of `running`, `stopped`, `refused`, `failed` and `unheard`;
why, one of a short list of words (`started`, `resumed`, `reset`, `completed`, `stop`, `model_refused`, `sign_in`, `start`, `crashed`, `usage_limit`, `was_cut`, `cut_again`, `no_heartbeat`); since when the state stands; and when its runner was last heard from.
`reasonAt` is when the reason was said, which is another moment than `since` where the reason changed under a state that stayed, a new conversation or a turn that completed while the agent ran on:
the same moment as `since` where the two came together, `null` where the console keeps none, a row of before; a reason is shown beside this moment or beside none, never beside `since`.
`until` is until when it stands so, where its runner said ([ADR-0150](../../adr/transcript-and-usage.md)): the moment a usage limit resets, or its runner goes on with work that was cut, `null` where nothing says.
It is `null` until a runner has said anything of the account, and answered to whoever sees the account.
`work` is what the account is at ([ADR-0332](../../adr/transcript-and-usage.md)), answered while its state is `running`, to whoever sees the account, and left out otherwise and where an image of before took the last events of its session, until the next comes: `{ "turn", "subagents", "lastAt", "turnEndedAt", "endedAt" }`.
`turn` is the turn under way, `{ "since", "by" }`: since when, and what began it, the source of the first signal it was handed that did not wait, `agent` or `own` in the place of `person` where another agent account or the account itself sent it, `runner` where the runner's own word began it and `itself` where the product did; `null` where none is.
`subagents` is the sub-agents at work, `{ "count", "since" }`, a hundred at most and since the oldest of them; `null` where none is: they may go on past the turn that started them.
`lastAt` is when anything was last heard of its session, `turnEndedAt` when its last turn ended, and `endedAt` when the last of its work did, `null` while any is under way; each `null` where nothing says.
The moments are the console's own, of when it received what says so.
A turn and a sub-agent are under way only in the open session its runner names, so that nothing is of an account whose runner died in the middle of one, and nothing is while its runner waits to go on with work that was cut.
What was cut ended when its runner says it was and not when it was back to say so: a moment between the last the console heard of it and that word, or the last it heard where the runner says none.
A turn an error ended, a usage limit say, ended with the last that was heard of it, and not when the agent was back.
The pages and the command show an account as at work while `turn` or `subagents` says any, and as free otherwise: the word is read off the answer alone and by no clock, so that a card, the line over a list and the command say one word of one answer.
For a minute after `endedAt` the line beside the word says that it just finished: that minute is counted where it is shown, and no answer says it.
Each list of the Agents page has first the accounts that need a look, refused, failed or not heard from, then the others, those that are out last, each by name, and a line over it that says how many stand how.
`usage` is what its product last said of what its subscription allows ([ADR-0156](../../adr/transcript-and-usage.md)), a window each, `{ "name", "used", "resetsAt", "near"?, "at" }`:
the name its driver gives the window, the share used from 0 to 1 and the moment it resets, `null` each where the product does not say, whether the product calls it near its limit, and when the product said so.
It is answered to whoever sees the account, and left out where its runner has said none; a window whose reset has passed is of a window that is over, and the pages and the command leave it out, as they do one that names no reset once it was last said more than eight days ago.
Which windows there are is the product's to say, and none is expected: a plan that keeps no short window is answered without one.
`runner` is what its runner last said of itself and what was chosen for it, `{ "delivered", "latest", "session", "machine", "runner", "product", "offers", "running", "settings" }`, answered to the account's supervisors and to the account, `null` to anyone else.
The console says when it last heard and claims nothing more ([ADR-0020](../../adr/runs-and-reviews.md)): a runner not heard from for five minutes is noted `unheard` by the worker, and its next heartbeat says how the agent stands again.
One a supervisor stopped is not: it stays `stopped`, and `heardAt` says how long its runner is silent.

## The heartbeat and the stream of signals

**The runner's own**, for an agent account (`agent.not_found` for a person) on the session of its command signed in as itself ([`console login --self`](tokens-and-sessions.md#connecting-an-agent)); its browser, or a token it made, is `agent.own_command`, since the command's session is the runner's one credential.

- `PUT /api/v1/agents/me/runner` is the heartbeat:
  how the agent stands and why, as `reasonAt` when the runner said the reason, which the console keeps under a state that stays, held between the moment the state began and now, as `until`, optional, until when where the runner knows,
  the moment a usage limit resets ([ADR-0150](../../adr/transcript-and-usage.md)), the last signal delivered, the open session, the machine, the runner's version, the product and what it offers to choose from, what the session runs with, as `signIn`
  when the product's sign-in ends and by whose word ([ADR-0261](../../adr/runner.md): `{ "endsAt", "by" }`, a moment and `product` or `secret`;
  `null` where the runner knows none), which the console keeps as last said, answers as `runner.signIn` of the account where the runner knows one, and has [a notice](notices.md) of once the end is within three days, as `kept`, optional,
  what keeps the runner running as it finds of itself ([ADR-0292](../../adr/runner-service.md):
  `{ "by", "login" }`, the service's name on one line or `null` for none of the command's, and whether it ends with a login session of the OS account, `true`, `false` or `null` where nothing says), which the console keeps with where the runner runs as the last heartbeat said, none where it said none, and answers as `runner.kept` of the account to whoever reads its runner, as `load`, optional,
  what the runner last measured of its machine ([ADR-0293](../../adr/runner-service.md):
  `{ "at", "account", "machine" }`, when it was measured, the OS account's `processes`, their `memory` in bytes and their `cpu` in hundredths of one core, with `lasting`, how many of them have run for more than a day outside the runner's tree, their memory, and `MAX_RUNNER_LASTING` at the most `named` by the program alone within `MAX_RUNNER_PROGRAM_LENGTH`, with its memory and whole days,
  and the machine's `cores`, `cpu`, the work of all of them in hundredths of one core ([ADR-0298](../../adr/runner-service.md)), `load`, `memory`, `free` and `swap`, each figure a count or `null` where the system gives none),
  which the console keeps while the runner is on the same machine, none once the machine's name is another, and answers as `runner.load` of the account to whoever reads its runner, its `machine` part to whoever administers the workspace alone, as `usage`
  what the product last said of its allowance ([ADR-0156](../../adr/transcript-and-usage.md):
  up to eight windows, a name of forty characters on one line, a share from 0 to 1 or `null`, moments), which the console keeps a window at a time until each resets and answers as `usage` of the account, and as `sources`
  how each wake source the runner keeps beside the console's own stands ([ADR-0144](../../adr/runner.md): `{ "name", "state", "since", "why"?, "reason"?, "places"?, "gathering"?, "outside"? }`, the state one of `connected`, `waiting` and `failing`, up to ten;
  `why` is the source's own words and `reason` the name of the reason where it has one (`WAKE_SOURCE_REASONS`; a name of up to forty lowercase letters, digits and underscores is taken, since a newer runner may have another), which the account's page says in its reader's language in place of the words;
  `places`, where the source listens at several places that stand each by itself, the account's other consoles, is `{ "name", "state", "reason"? }` of each by its host, up to twenty;
  `gathering`, where the source gathers and listens ([ADR-0216](../../adr/messenger.md)), is `{ "token", "waiting", "refused", "at" }`:
  whether the account's store keeps the token the source reads a conversation with, how many conversations hold something that waits to be read and how many could not be read (`refused`), 9999 each at most,
  and when it last gathered or began to, `null` where it has not;
  `outside`, where the source counts what people outside the console wrote ([ADR-0354](../../adr/messenger.md)), is `{ "day", "messages", "wakes", "left", "waiting", "most" }`: when the day began, four counts of 9,999,999 at most,
  and up to three `{ "writer", "messages" }`, a writer an id of a letter or a digit, then letters, digits, `.`, `_` and `-`, 64 at most, with nothing else kept of what is sent beside them), which the console keeps as last said and answers as `runner.sources` of the account where a runner said any, and as `jobs`, optional,
  the jobs the runner runs by itself ([ADR-0295](../../adr/runner.md):
  `{ "name", "every", "command", "wake", "ranAt", "ended", "code"?, "since", "skipped" }`, up to ten, a name of up to 32 lowercase letters, digits and hyphens, the minutes between two runs from 1 to 1440, the command in a line of 200 characters at the most, what it wakes for one of `failure`, `output` and `either`, when its last run ended and how, `ok`, `failed`, `timeout` or `unstarted`,
  `null` each where it has not run, the exit code where it ended by itself, since when what it wakes for holds or `null`, and the runs skipped, 9999 at most), which the console keeps as last said, none where a heartbeat names none or leaves them out, and answers as `runner.jobs` of the account to whoever reads its runner, the two words read as words there;
  never a word a job wrote, and a key the console does not know is not kept; every line bounded and read by schema (`request.invalid`), the body up to 64 KiB (`request.too_large`).
  It answers `{ "latest", "delivered", "settings", "state", "listens", "settingsRevision" }`: the number of the account's newest signal; the most the console was ever told was delivered, where a runner that lost its own count goes on from;
  the model and the effort chosen for it, `null` each for the product's own, and a choice this heartbeat's `offers` do not list, where they list any, is `null` from then on, since what is chosen is kept among what the product offers;
  how the console has the agent, which is `stopped` whatever the runner says while a supervisor's `stop` stands; and how many times the account said anew where it listens at a messenger, by which its runner reads the places again only when they changed;
  and `settingsRevision`, how many times the account's settings were said anew ([An account's settings](#an-accounts-settings)), by which its runner asks for them again only when they changed.
  A state that changed is `agent.state_changed`, by the account.
- `GET /api/v1/agents/me/signals/stream?after=<number>` is a stream of server-sent events, each `signal` with a signal as its data and its number as its id, from the number after `after` on, in order, with a comment in the silences.
  `Last-Event-ID` is read in place of `after` where it is further on.
  The stream ends when the command's session does, and when the process closes.
  What the account's own session reported of a turn (below) comes on the same stream as an event `report`, with the report as its data and no id:
  it is no signal and has no number, and a command that knows no such event passes it over.
  One whose stream ended before it was written, or as it was, comes on the next stream, so a reader knows a report by its `key`; one written to a connection that is gone and that the console has not heard the end of yet is lost, and the runner lets its turn go as one nothing was heard of.
  It counts among the streams the account holds (`feed.too_many`).

## The record of signals

**The record.**
`GET /api/v1/agents/<handle>/signals?before=&limit=` answers `{ "items": [signal, ...], "more", "delivered" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the number `before` on, to the account's supervisors (`auth.forbidden` for whoever sees the account and does not supervise it),
within the transcript's window ([ADR-0245](../../adr/transcript-and-usage.md)): the signals the console received within the last week, the last thirty days for an administrator, and every one past `delivered` whatever its age; `more` says nothing of what lies past the window.
`delivered` is the number of the last signal delivered, every one before it too ([ADR-0131](../../adr/agent-sessions.md)), as the account's runner last said, `0` for none: a signal of the record is delivered where its number is no more than that, and waits otherwise.
It follows the runner's heartbeat, so a signal the product has just taken reads as waiting for a moment.
A signal that waits says `"waits": true` ([ADR-0214](../../adr/decisions-and-notifications.md)), and one that wakes leaves the field out: one that waits begins no turn, and is not delivered until what wakes the account next carries it.
`GET /api/v1/agents/me/signals` answers the same to the account itself, on a session of its own, a browser's or its command's, the whole of what it was sent.
A signal is no event of the board's feed.

## Sending a signal

**Sending one.**
`POST /api/v1/agents/<handle>/signals`, for a supervisor, signed in on the console's own pages or through their agent's token ([ADR-0021](../../adr/sign-in.md)), takes `{ "kind", "text", "set", "waits" }` and answers `201` with the signal, numbered next on the account's record and naming who sent it and the agent they sent it through.
A `tell` or an `interrupt` carries files as a form in place of the JSON ([ADR-0095](../../adr/agent-sessions.md)):
the part `signal` with what the JSON would say, and a part `file` for each, up to `MAX_SIGNAL_ATTACHMENTS`, of any kind, each with a name that is one line and no path and not empty, within `MAX_FILE_BYTES` together (`request.too_large`); the signal's `attachments` name them, `{ "id", "name", "size", "contentType" }` each.
A picture is one by its bytes, a PNG, a JPEG, a GIF or a WebP, whatever the form calls it; any other file is kept as the media type its part names, and one whose part calls it a picture while its bytes are none is kept as `application/octet-stream`.
A picture is kept without what is written in it beside the image, and one that cannot be read to its end refuses the signal with every file sent beside it (`file.unreadable_picture`; [ADR-0263](../../adr/documents-and-files.md)).
`GET /api/v1/agents/<handle>/signals/<number>/files/<id>` answers the bytes of one to the account's supervisors, of a signal they read of the record, and `GET /api/v1/agents/me/signals/<number>/files/<id>` to the account, whose runner hands them to the agent:
a picture shown in place under its kind, any other file as `application/octet-stream` with `content-disposition: attachment` and its name, both with `nosniff` and a policy that runs nothing; `file.not_found` for an id that is not that signal's.
`kind` is one of `wake`, `tell`, `interrupt`, `stop`, `restart`, `reset` and `set`; `text` is up to `MAX_SIGNAL_LENGTH` characters, which a `tell` needs and an `interrupt` takes:
with none, an `interrupt` stops the turn under way so that what the agent was sent and has not taken is read now ([ADR-0098](../../adr/agent-sessions.md));
`set` is `{ "model", "effort" }` for the kind `set`, one or both, a field left out staying as it is and `null` meaning the product's own again, each one of those the runner last offered where it offered any (`signal.not_offered`);
`waits`, optional, is `true` for a `tell` that changes nothing of what the account does now ([ADR-0214](../../adr/decisions-and-notifications.md)): it begins no turn, and is read with what wakes the account next; said of another kind it is `request.invalid`.
A `stop` makes the agent `stopped` at once, by whoever sent it, and it stays so until a supervisor sends a `restart` or a `reset`; a `set` is kept with the account, and its runner applies it.
The account's stream is woken in every process, on a channel of the accounts' own, which wakes no reader of the board's feed.

## A wake the runner raises

**A wake the runner raises itself.**
`POST /api/v1/agents/me/signals`, for an agent account on its command's session, as the heartbeat is (`agent.own_command`, `agent.not_found`): `{ "kind": "wake", "source": "messenger", "key", "text", "waits" }`, what one of its wake sources heard on the machine ([runner.md](../runner/wake-sources.md)).
`key` is a line up to `MAX_SIGNAL_KEY_LENGTH` saying what it is about, a thread say; `text`, optional, is someone else's words, bounded as a signal's are;
`waits`, optional, is `true` where the source says that the wake begins no turn ([ADR-0214](../../adr/decisions-and-notifications.md)).
It answers `201` with the signal, recorded under the next number of the account's record, by nobody, and sent on the account's stream in its order.
Nothing else is raised this way, any other `kind` or `source` being `request.invalid`: a runner tells its own agent nothing in a supervisor's name, the board's or the console's.
A `kind` of a supervisor's, a tell, an interruption, a stop, a start, a reset or a setting, is `auth.forbidden` (`403`) in words, since the account's own command reaches this route with it too: nobody supervises themselves ([ADR-0180](../../adr/agent-accounts.md)).
A runner raises 600 wakes within an hour at most ([ADR-0132](../../adr/runner.md)): one more is `signal.too_many` (`429`), with `retry-after`, the seconds until the hour has room, and nothing recorded.
What a supervisor, the board and the schedule send is not counted.

## A wake and a reset of the account's own

**A wake an account raises for itself** ([ADR-0145](../../adr/agent-sessions.md)).
`POST /api/v1/agents/me/wakes`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.not_found` for anyone else): `{ "text"?, "at"?, "key"?, "every"? }`.
With neither `at` nor `every` it answers `201` with `{ "signal": { "number" }, "kept": null }`: a `wake` of the account's record, `source: "person"`, sent by the account.
An account raises 30 within an hour, counted apart from its runner's and together with those kept for later as they are raised: one more is `signal.too_many` (`429`), with `retry-after`.
A browser's session asks from the console's own pages alone (`auth.forbidden_origin`), as wherever something is changed.
With `at`, a moment to come within 31 days (`request.invalid` otherwise), the wake is kept under `key`, `wake` where none is said, up to 40 lowercase letters, digits and hyphens, a second under a key taking the first one's place: `201` with `{ "signal": null, "kept": { "key", "at", "text", "createdAt" } }`; an account keeps 20 (`wake.too_many`, `409`).
`GET /api/v1/agents/me/wakes` answers `{ "items": [...] }`, the soonest first, as `GET /api/v1/agents/<handle>/wakes` does to the account's supervisors; `DELETE /api/v1/agents/me/wakes/<key>` takes one away and answers what is left (`wake.not_found`, `404`), with `waiting`, the number of its signal, where the last one it raised still waits for the agent.
The worker raises a wake kept when its moment has come ([runner.md](../runner/an-accounts-own-wakes.md)).

**One that comes again** ([ADR-0397](../../adr/runner.md)).
With `every`, `{ "hours" }` or `{ "at", "days"? | "monthDay"? }`, the wake comes again under `key`, which is needed and is not `wake` (`request.invalid` otherwise).
The console counts its first time by the workspace's clock: `at` beside it is taken with `hours` alone, and is the first of them.
`text` left out keeps the words of the one that comes again under the key, and is `request.invalid` where there is none.
`201` answers `{ "signal": null, "kept", "replaced"?, "waiting"? }`: `kept` with `every` and `at`, its next time, `replaced`, the wake whose place it took, and `waiting`, the number of that one's last signal where the agent has yet to take it.
A wake with `at` and no `every` under the key of one that comes again is `wake.comes_again` (`409`), and nothing is changed.
Where wakes are listed, one that comes again has `every`, `last`, `{ "signal", "at", "how" }`, once it was raised, and `passed`, `{ "times", "since" }`, where it came without a wake of its own since.
`DELETE /api/v1/agents/<handle>/wakes/<key>` takes a wake of the account's away for a supervisor of it (`auth.forbidden`, `403`; `wake.not_found`, `404`), answers the same, and tells the account by a signal that waits.

**A new conversation an account begins for itself** ([ADR-0154](../../adr/agent-sessions.md)).
`POST /api/v1/agents/me/reset`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.own_command`; `agent.not_found` for anyone else): `{ "text" }`, why, which is needed, up to `MAX_SIGNAL_LENGTH` characters and not blank (`request.invalid`); nothing else it sends is read.
It answers `201` with the signal: a `reset` of the account's record, `source: "person"`, sent by the account, which its runner takes when the turn under way is over, the next session beginning with a new conversation and these words ([runner.md](../runner/an-accounts-own-reset.md)).
It changes nothing of how the agent stands: while a supervisor's stop stands it is `agent.stopped` (`409`), with nothing recorded, and it takes no stop away.
An account begins 6 within an hour, counted apart from what a supervisor sends: one more is `signal.too_many` (`429`), with `retry-after`.
A browser's session asks from the console's own pages alone (`auth.forbidden_origin`).

**What a session of an account's product reports of a turn** ([ADR-0383](../../adr/agent-sessions.md), [ADR-0391](../../adr/transcript-and-usage.md)).
`POST /api/v1/agents/me/reports`, for an agent account on a session of its own and never a token it made (`agent.own_command`; `agent.not_found` for anyone else), sent by `console agent record` where the account's product works on a machine its runner cannot reach ([A desk away](../runner/a-desk-away.md)).
It takes one report (`agentReportSchema`): `{ "session", "key", "over", "model"?, "effort"?, "version"?, "tokens"?: { "read", "cached"?, "written"?, "context"? }, "read"?: { "said", "named" }, "events": [{ "kind", "text", "tool"?, "id"?, "error"? }], "left"? }`.
`session` is the session at the product's provider the report is of, as the product names it there, and the account's runner reads the reports of the one it speaks to alone;
`key` names the report, by the last line of the turn it is of; `over` says that the turn ended; `kind` is `assistant`, `thinking`, `tool_call` or `tool_result`; `left` is how many more the report had no room for.
`read` is which signals the turn read in the runner's messages, `said` whole and `named` alone, each as ranges `[from, to]` of their numbers, 200 at the most; it is left out where the product's record does not tell.
A report holds 200 events of 2,000 characters each at the most and 48 KiB in all (`request.invalid`, `request.too_large`), and a count of nothing read is left out, never sent as zero.
The console takes the values of the account's secrets out of every text of it, as the account's runner does of what it records, with the credential the request presents and whatever has the shape of a sign-in of the console ([The transcript](../runner/the-transcript.md)).
It keeps the report as data until that runner read it, and runs nothing of it: `201` with `{ "known": false }`.
A report of a name the account sent before changes nothing: `200` with `{ "known": true }`.
A report whose own name, or its session's, holds a value of the account's secrets is `request.invalid`.
An account's sessions report 600 within an hour: one more is `agent.too_many_reports` (`429`), with `retry-after`.
Both are looked at before anything else of a report: for one that is not kept, no secret of the account's is opened.
The console keeps the words of a report until the account's runner was sent it, and of the latest 200 at the most; it keeps the name of each for an hour, and of the latest 200 for longer.

## A messenger: who wrote, and where the account listens

**Who wrote at a messenger** ([ADR-0164](../../adr/messenger.md)).
`POST /api/v1/agents/me/writers`, for an agent account on a session of its own, and for any other member as the last lines of this part say:
`{ "messenger", "accounts": [{ "workspace", "account" }, ...] }`, the messenger by its name as a wake source is named (`slack`) and up to `MAX_WRITERS_ASKED` accounts, each by the messenger's ids for its workspace and for itself, letters, digits, `.`, `_` and `-`, 64 at most (`request.invalid` otherwise).
It answers `{ "items": [{ "workspace", "account", "told", "member" }, ...] }` in the order asked: `told`, whether the console is told the accounts of that workspace at all, by a plugin that is enabled and holds `people:accounts`;
and `member`, `{ "login", "kind", "supervisor", "administrator", "line" }` for the active member whose account it is, `login` being `null` for one the account may not see and has not in its reporting line, `supervisor` being whether they supervise the account that asks, an administrator or above it in the reporting line at any level,
`administrator` whether they administer the workspace, and `line` where they stand in the asker's reporting line, `"manager"` whom it reports to, `"above"` anyone further up, `"report"` whoever reports to it, `"below"` anyone further down, `null` nowhere in it, or `null` for an account that is no member's as far as the console is told.
It changes nothing.
A runner asks it for its wake sources, and `console agent messages` for the lines it prints.
**Asked by any other member**, or with a token the account made ([ADR-0394](../../adr/runner.md)), it answers who is a member and no more: `supervisor` is `false` and `line` `null` of everyone, and `administrator` is `true` only of one the asker sees.
An agent account that is a member of this console and has its runner at another asks so ([other-consoles.md](../runner/other-consoles.md#who-wrote-at-a-messenger)).

**Where an account listens at a messenger** ([ADR-0190](../../adr/messenger.md), [ADR-0216](../../adr/messenger.md), [ADR-0323](../../adr/messenger.md)).
`POST /api/v1/agents/me/listens`, for an agent account on a session of its own, its command's or a browser's, and never a token it made (`agent.own_command`; `agent.not_found` for anyone else, a supervisor among them: the record is the account's own to say): `{ "listens": [{ "source", "place", "off"? }, ...] }`, one to fifty of them, all taken or none.
`source` is a wake source by its name, as the account's settings name one (`slack`); `place` is `<conversation>` or `<conversation>:<thread>`, each part a letter or a digit first, then letters, digits, `.`, `_` and `-`, 64 at most (`request.invalid` otherwise), which the console keeps as a name and reads nothing in but whether it is a thread's.
A conversation said with `off` is kept, as one left out of what the account's runner hands it gathered; said without, it is kept as one the account follows, which puts back one that was left out: no conversation is heard whole, and what following one means is its wake source's to say ([runner/wake-sources.md](../runner/wake-sources.md)).
An account leaves 50 out: one more is `agent.too_many_listens` (`409`), with nothing of the request kept; one left out that is said so again takes no place more and is written with the moment of this word, as one followed is.
Its word of 100 conversations followed is kept, the oldest let go of where one more is said; each saying of one counts from then, so one said again is not the oldest.
A thread is kept as followed or, with `off`, as let go, a word of its own since the account's runner may follow a thread by itself; each saying of a thread counts from then, and the word of 100 threads is kept, the oldest let go of where one more is said.
With `writers`, beside `listens` or alone, the account says how it takes a writer at a messenger ([ADR-0355](../../adr/messenger.md), [runner/messenger-outsiders.md](../runner/messenger-outsiders.md)): `{ "writers": [{ "source", "writer", "how" }, ...] }`, one to two hundred of them, all taken or none.
`writer` is the account the messenger gives them, a letter or a digit first, then letters, digits, `.`, `_` and `-`, 64 at most, kept as a name; `how` is `now`, `gathered` or `off`, or `default`, which takes the word back; a body with neither list is `request.invalid`.
`*` as the `writer` is whoever the console can say nothing of at that source, one word among the 200: `now`, `gathered` or `default`, and `off` is `request.invalid`, since a supervisor may be among them.
A runner made before that word takes it for a writer it never meets.
Its word of 200 writers is kept: one more is `agent.too_many_writers` (`409`), with nothing of the request kept, while one already kept is said another way whatever is kept, and one taken back in the same request makes room for the one after it.
No word holds against a supervisor of the account: who is one is asked by its runner as a message arrives, and nothing is refused here for whom a word names.
It answers `{ "items": [{ "source", "place", "off", "at" }, ...], "revision", "writers": [{ "source", "writer", "how", "at" }, ...] }`, the places by source and place, a conversation before its threads, `off` being false for a thread or a conversation followed: `revision` counts the sayings, and is what the heartbeat answers as `listens`.
`writers` are its words of writers, by source and account, each with how and when it was said; a saying of either list counts in `revision`.
`GET /api/v1/agents/<handle>/listens` answers the same to the account, as `me` or by its handle, and to its supervisors (`auth.forbidden` for anyone else who sees the account).
To the account alone it answers `removed` besides, where an administrator removed what someone outside wrote within the last two days ([Erasing a member](erasing-a-member.md)): `[{ "digest", "until" }, ...]`, the oldest first, `digest` being the SHA-256 of the wake source, a line's end and the writer's account, and `until` the moment it is said until.
Its runner lets go of what it holds of each, once for each such moment; a removal counts as a saying, so `revision` tells the runner of it.
The account's page shows what it answers on Settings, to those it answers and to nobody else, read there and changed by the account's command alone ([ADR-0209](../../adr/messenger.md)): what it follows, then what it left out or let go of, the conversations before the threads and the latest word first, ten at a time, each opened at its messenger where the workspace names that one's address.
A browser's session says from the console's own pages alone (`auth.forbidden_origin`).
Nothing is written to the feed.

## An account's settings

How an agent account runs, as the console keeps it ([ADR-0385](../../adr/agent-settings.md)); [runner/settings.md](../runner/settings.md) says each key, whose word it is and how a runner takes them.

`GET /api/v1/agents/<handle>/settings` answers them to the account, as `me` or by its handle on a session of its own (`agent.own_command` for a token it made), and to its supervisors (`auth.forbidden` for anyone else who sees the account, `agent.not_found` for whoever does not):
`{ "settings", "costMembers", "revision", "moved", "updatedAt", "notRead" }`, the settings with every key left out that is at its default, `{}` for an account nobody said one of; the members `costs` names, in its order; how many times they were said anew, which the runner's heartbeat is answered too (`settingsRevision`);
whether a desk's `runner.json` was taken into them already; when they were last changed, `null` for never; and what is kept of them and not read, a list of names, each a key or a word under one by its path (`gather.quiet`), `[]` for nothing.
One of `costMembers` is `id`, `login`, `name`, `avatar`, `kind`, `handle`, `avatarParts` and `answers`, whether their answer counts now, whoever asks: also of a member they see by no other rule, since nobody who may answer for an account is hidden from it or its supervisors ([ADR-0418](../../adr/agent-settings.md)).
`notRead` is what a later release wrote and this one does not know: it is left out of `settings`, alone, and stands as it is until its key is put back to its default ([What is kept](../runner/settings.md)).
A reader older than the console passes over what it does not know in the same way.

`PATCH /api/v1/agents/<handle>/settings` changes them, for the same askers, a browser's session from the console's own pages alone (`auth.forbidden_origin`): `{ "settings": { "<key>": <value> | null, ... }, "revision"?, "notRead"? }`.
Each key named is said whole, `null` puts one back to its default with all that is kept under it, and a key left out stays, as does what is not read, also under a key that is named.
A key said with nothing under it (`{}`) is emptied: it is at its default from then on, and what is not read of it stays.
A key or a word under one that is not known, or a value a key does not take, is `request.invalid` with the path and why, and nothing is kept, as it is for a member put in `costs` who is not in, whom whoever asks does not see, or who is the account or reports to it; a body past 64 KiB is `request.too_large`, and settings that would be more than 32 KB as JSON are `agent.settings_too_large` (`413`).
A request that names a key which is not the asker's to say is refused whole (`403`): `agent.setting_supervised` for the account naming `costs`, `gather` or `runs`, `agent.setting_own` for a supervisor naming `secrets`.
With `revision`, the count whoever asks read, a change made meanwhile is not written over: `agent.settings_changed` (`409`).
With `notRead`, what whoever asks was answered and did not read itself, by the same paths, each of these stays as it stands under a key that is said whole: a reader older than the console takes nothing away by not knowing it.
It is 1000 paths at the most, each of 512 characters.
It answers them as they are then; a request that changes nothing counts nothing, in whatever order its words are.
A change is `person.updated` in the workspace's feed, by whoever made it and through which agent, with `fields: ["settings"]` and no value.

`runs: "hosted"` said of an account that did not run there is refused with `agent.no_hosting` (`409`) where the deployment runs no account itself.

`GET /api/v1/agents/<handle>/hosting` answers the same askers how the account stands at the console ([runner/at-the-console.md](../runner/at-the-console.md)):
`{ "up", "hosted", "waits", "restingAt", "queuedAt" }`, whether the deployment runs accounts itself now, whether this one is to run there, why it does not (`driver`, `machine`, `sign_in`, `place`, `volume`, `network`, `platform`,
`changed`, `room`, `start`, or `null`), since when it rests, and since when a message of it waits for its turn, once that is longer than three seconds and until its call begins ([ADR-0380](../../adr/runner-service.md)).

`GET /api/v1/agents/<handle>/move` answers the same askers the last move between a machine and the cloud that was asked of the account ([runner/at-the-console.md](../runner/at-the-console.md#moving-between-a-machine-and-the-cloud), [ADR-0412](../../adr/agent-accounts.md)), and so does every change of it:
`{ "move" }`, `null` where none is, else `{ "to", "driver", "askedBy", "askedAt", "stands", "saidAt", "brought", "stays", "needs", "waits", "movedAt" }`.
`stands` is `preparing`, `help`, `ready` or `moved`, and `preparing` with a `saidAt` is of one that was ready then, worked on, and looks again before it goes; `brought`, `stays` and `needs` are lines in the account's own words; and `waits` is what is not there yet of what it needs where it goes, of `hosting`, `sign_in`, `place`, `login` and `machine`.

- `PUT` of it with `{ "to": "cloud" | "machine", "driver"? }`, by whoever supervises the account (`auth.forbidden` otherwise, the account itself among them), with a session or a token: the account is woken to get ready.
  One that is ready to go there stays so and is woken by nothing, and one that is to look again is woken to it once more; another `driver` named for the same place is taken, and nothing else changes.
  The move is in the name of whoever asked last, and `brought` and `stays` stand.
  A product that works on a machine alone, and the place the account runs at already, are `request.invalid`; the cloud where the deployment runs no account itself is `agent.no_hosting` (`409`).
- `DELETE` of it, by the same, calls off one that is not made, and the account is told so with what it had brought; where none is it changes nothing.
- `PUT /api/v1/agents/me/move/prepared` with `{ "brought", "stays", "needs" }`, on the command signed in as the account (`agent.own_command` otherwise): how it stands, whole, 500 characters a line and twenty lines of each at the most; of `brought` and `stays` four more, for what the command adds by itself.
  With nothing needed it is ready.
  Where nobody asks it to move now, or it did not begin yet where it works now, it is `agent.no_move` (`404`).

`GET /api/v1/agents/<handle>/product-sign-ins` answers the same askers which sign-ins of its products are linked for the account, and never one ([runner/at-the-console.md](../runner/at-the-console.md#the-sign-in-of-its-product)): `{ "changes", "items", "linking" }`, of each `{ "driver", "form", "standing", "linkedBy", "linkedAt", "endsAt" }` with `standing` one of `good`, `out` and `left`.
`changes` is whether the reader may change them as below, on this very request.
`linking` is the one that was begun, or `null`: `{ "driver", "state", "startedBy", "yours", "endsAt", "link", "code", "takesCode", "problem" }`, where `yours` is `false`, and `link` and `code` are `null`, for whoever did not begin it and for a token or a command of whoever did, and `problem` is one of [the reasons](../runner/at-the-console.md#linking-one) it came to nothing.

Whoever supervises the account changes them, a person or an agent account, on their own session at the console's own pages alone (`auth.session_required` else); each answers the whole as above.

- `POST .../product-sign-ins` with `{ "driver", "text" }` links the file a machine keeps the sign-in in; one that is none is `agent.sign_in_unread` (`400`).
- `DELETE .../product-sign-ins/<driver>` takes one away (`agent.sign_in_not_linked`, `404`).
- `POST .../product-sign-ins/linking` with `{ "driver" }` begins one at the product's page, and lets go of the one before; `DELETE` of it lets go.
- `POST .../product-sign-ins/linking/code` with `{ "code" }` hands over the code that page gave, by whoever began it (`agent.sign_in_not_begun`, `409`).

The two `POST` that begin one are refused with `agent.no_hosting` (`409`) where nothing runs accounts now.

`GET /api/v1/workspace/hosting`, an administrator's (`auth.forbidden` otherwise), answers `{ "up", "heardAt", "since", "version", "accounts", "waiting" }`:
when the role last said that it is there, since when its word has stood without a gap (`null` where that is not known) and at which version, how many accounts are to run there, and how many of them wait for something, those that never began left out.

`GET` and `PUT /api/v1/agents/me/runner/left` are the runner's of a machine, on the command signed in as the account (`agent.own_command` otherwise, `agent.not_found` for a person), as the account moves between the two ([ADR-0392](../../adr/runner-service.md)).
`PUT` takes what it keeps as it lets the account go, `{ "machine", "state", "kept" }`, of 2 MiB at the most: the machine as its heartbeat says it, what a runner keeps from one start to the next or `null`, and what each wake source keeps, by its name, pairs of an id and a word, 2000 a source at the most and 200 characters each.
What is of that machine alone in `state` is left out as it is kept; a list of signals in it holds numbers or ranges `[from, to]`, 500 at the most, and `turns`, those not known to be over, fifty.
It answers `{ "taken" }`: `false` where the settings do not say the console, where another machine was the last heard of, or where the console's own runs the account already, unless that one began without what this machine keeps, which is then taken once.
`GET` answers `{ "held", "state", "kept", "behind" }`: whether the console's own runner has the account still, and what it left, `null` and none where nothing stands that is newer than the last word of a machine's runner; `state` is read as a runner's own file is, word by word.
`behind` is `{ "machine", "after" }` where the console's own began without what the runner of that machine keeps and has not been left it since, `after` being the last signal it was known to have, and `null` otherwise.

While the console's own runner has the account, or had it last and no machine's asked for what it left, another command of it that asks as its runner is out of turn: its heartbeat is answered how the account stands, with `elsewhere: true`, and changes nothing of that, and its stream of signals ends at once.
A wake it raises is taken as any is, by its key.
Once the console's own let go and the settings say a machine, whoever asked with `GET` has the turn, and is answered what was left until it is heard.

`POST /api/v1/agents/me/settings/moved` is the runner's, on the command signed in as the account (`agent.own_command` otherwise, `agent.not_found` for a person): `{ "settings": { ... } }`, what a desk's `runner.json` names of them, every key but `runs`.
Once an account: each key fills what the console holds no word of, the account is marked (`moved`), and it answers the settings as they are then.
Asked again, by this runner or another desk's, it takes nothing and answers the same; and so it does for an account made since 0.9, which is marked from its making.

## An account's environments

`GET /api/v1/agents/<handle>/environments` answers a supervisor and the account itself where its command is signed in away from every machine ([runner/a-desk-away.md](../runner/a-desk-away.md#the-sign-in-an-environment-is-given)): `{ "changes", "items" }`, of each `{ "id", "name", "createdAt", "expiresAt", "lastUsedAt", "madeBy", "standing" }`, and never a secret.
`standing` is `good`, or `left` once whoever made it supervises the account no more, when it lets nobody in.
`changes` is whether the reader may change them as below, on this very request.

Whoever supervises the account changes them, a person or an agent account, on their own session at the console's own pages alone (`auth.session_required` else).

- `POST` with `{ "name", "days" }` makes one, for ninety days where none are said and 365 at the most: `{ "environment", "url", "secret" }` (`201`), the secret this once; `agent.too_many_environments` (`409`) past twenty.
- `DELETE .../environments/<id>` ends one (`204`, `agent.environment_not_found`).
