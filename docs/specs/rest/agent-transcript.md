# An agent account's sessions and transcript

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## The sessions and the transcript

A session is the lifetime of one process of an agent account's product, and leaves a transcript that the console keeps for good ([ADR-0086](../../adr/transcript-and-usage.md)), and deletes only with an account an administrator erased ([Erasing a member](erasing-a-member.md)).
The bodies and their bounds are in [runner.md](../runner/the-transcript.md); the routes, who asks them and what they refuse are here.
Nothing of it is an event of the board's feed.

A session is `{ "id", "month", "startedAt", "endedAt", "ended", "product", "model", "effort", "resumed", "machine", "events", "lastEventAt", "away", "older" }`: the month it began in (`2026-11`), under which everything of it is kept; when and how it ended (`stopped`, `restarted`, `reset`, `crashed`, `exited`, or `taken_over` by a session begun after it), `null` each while it is open;
what it ran, with which model and effort, whether it went on with the conversation before, and where;
the product as its runner said it, `{ "name", "version" }`, with `tools` where the record holds no tool call as it is made ([ADR-0391](../../adr/transcript-and-usage.md)): `reported`, with the end of the turn, or `unsaid`, never;
the number of its last event and when that came; `away`, whether its month is not with the database now, put away by the worker or by whoever keeps it, or every event of it is past thirty days;
and `older`, what of its events the asker does not read ([ADR-0230](../../adr/transcript-and-usage.md)):
`{ "upTo", "kept" }`, the event `upTo` and those before it, which arrived over a week ago and an administrator alone reads (`kept: "administrators"`), or over thirty days ago and nobody reads through the console (`kept: "away"`), or `null` where the asker reads every one.

**The runner's own**, under `/api/v1/agents/me/sessions`, for an agent account on its command's session, as the heartbeat is (`agent.own_command`, `agent.not_found`).

- `POST` begins a session and answers `201` with it.
  One session of an account is open at a time: the one that was open ends as `taken_over`.
  An account begins 60 sessions within an hour at most ([ADR-0132](../../adr/runner.md)): one more is `transcript.too_many_sessions` (`429`), with `retry-after`, and the session that is open stays open.
- `POST .../<id>/events` takes `{ "events": [...] }`, a batch in order, and answers `{ "last" }`, the number of the session's last event now.
  A number the session has already changes nothing;
  `transcript.out_of_order` (`400`) for a batch not in order, `transcript.gap` (`409`) for one that would leave a gap, `transcript.unknown_file` (`400`) for a picture that is not the session's,
  `transcript.session_over` (`409`) for a session that ended, `transcript.away` (`409`) for one whose month is put away, `request.too_large` beyond 2 MiB, and `transcript.session_not_found` for a session that is not the account's.
  A session takes 60,000 events within an hour at most ([ADR-0132](../../adr/runner.md)): a batch that would take it past that is `transcript.too_many` (`429`), refused whole with `retry-after`, the seconds until it fits, and taken when it is sent again then; a batch sent again that holds nothing new is answered as ever.
- `POST .../<id>/files` takes a form with one part `file`, a picture (`image/png`, `image/jpeg`, `image/gif`, `image/webp`) up to `MAX_FILE_BYTES`, and answers `201` with `{ "id", "name", "size", "contentType" }`, what an event names it by.
  The picture is kept without what is written beside its image, and `size` is of the bytes kept; one that cannot be read to its end is `file.unreadable_picture` (`400`), and nothing of it is kept ([ADR-0278](../../adr/documents-and-files.md)).
  `transcript.too_fast` (`429`) beyond 60 a minute for one session.
  A picture is read through only once its session takes it ([ADR-0281](../../adr/documents-and-files.md)): one sent to a session that is not the account's or not open, or past the rate, is answered so, an unreadable one among them.
  A picture a transcript already keeps is never written again: one kept by a console of before with what was written beside its image keeps its bytes and its hash.
- `POST .../<id>/end` takes `{ "how" }` and answers the session; ended already, it stays as it ended.

A runner whose command is older than the console takes still writes the session it has open ([ADR-0025](../../adr/cli.md)): its events, its pictures, its end, and `GET .../<id>`, which says where it stands.
It begins none, and everything else it asks is `client.outdated` (`426`).

**Reading**, under `/api/v1/agents/<handle>/sessions`, for the account's supervisors, with a session or a token, and for the account itself, as `me` or by its handle, on a session of its own (`auth.forbidden` for whoever sees the account and does not supervise it; `agent.own_command` for a token the account made).
An event is read for as long as its age allows, by the console's clock from when it arrived ([ADR-0230](../../adr/transcript-and-usage.md)):
seven days by whoever does not administer the workspace, the account itself among them, thirty by an administrator, and past thirty days by nobody, whose reads answer it as one of a month put away; the session's `older` says how far.

- `GET ?before=&limit=` answers `{ "items": [session, ...], "more", "total" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the moment `before` on, which is a session's `startedAt`;
  `total` is how many there are from there on, this page and every one after it ([ADR-0275](../../adr/live-pages.md)).
- `GET .../<id>` answers one; `transcript.session_not_found` for a session that is not that account's.
- `GET .../<id>/events?after=&limit=` answers `{ "items": [event, ...], "more" }`, the events after the number `after`, and after `older.upTo`, in order, `limit` of them (100 where none is said, 500 at most).
  An event is `{ "n", "kind", "at", "text", "whole", "data", "files", "sealed" }`: `text` is the whole text, or its beginning where `whole` says how many bytes the whole is; `files` its pictures; `sealed` is `null`, or `{ "by", "at", "reason" }` for an event whose content was sealed, which then has no text, no facts and no pictures.
- `GET .../<id>/events/stream?after=` is the same as server-sent events: each `event` with an event as its data and its number as its id, a comment in the silences, and an `end` with the session as its data once it is over and everything of it was sent, after which the stream ends.
  `Last-Event-ID` is read in place of `after` where it is further on.
  Whoever watches is woken on the agent accounts' own channel, by the session, and the stream counts among those the reader holds (`feed.too_many`).
- `GET .../<id>/events/<n>/text` answers `{ "n", "text" }`, the whole text of one event; `transcript.event_not_found` for a number the session has not, or the asker does not read.
**Turns**, `GET /api/v1/agents/<handle>/turns?since=&before=&limit=`, read off the transcript without its content ([ADR-0233](../../adr/transcript-and-usage.md)), for whoever reads the account's sessions, as far back as they read its events:
  `{ "items": [turn, ...], "more", "since", "conversation" }`, the turns whose first event the console received from `since` on and before `before`, the newest first, `limit` of them (50 where none is said, 200 at most), or fewer with `more` where they hold many events: a page goes through some twenty thousand and holds a whole turn at the least, so `more` alone says whether to read on.
  Twenty pages of turns wait for others at one process of the console at the most; one asked beyond them, and a page that takes too long all the same, answers `request.too_slow` ([refusals.md](refusals.md)), and is asked again in a moment, with a smaller `limit`.
  `since` is as far back as the asker reads where it is left out or earlier, and the answer says which moment it read from; `before` is a turn's `received`, which reads on from it.
  A page ends between two moments: the turns the console received in the same moment as the last of the `limit` come with it, since a runner sends the events of several turns in one batch and the console receives a batch at one moment, so a page may hold more than `limit`, by the turns of one batch at most, and the next page, which begins before that moment, passes none.
  A turn runs from what the account was handed, or from what the product began by itself, to the `status` that says it completed (`turn: "completed"`), and is `{ "session", "n", "begun", "last", "received", "how", "woke", "tools", "subagentTools", "unknown", "read", "cached", "written", "context", "subagentsAfter" }`: its session and its first event's number;
  the runner's moments of its first and last events, and when the console received the first;
  one that was cut ended when its runner says it was, which it writes once it is back ([ADR-0321](../../adr/agent-sessions.md)), or with the last event before where it says no moment, and one an error ended, a usage limit say, with the last that was heard of it, not with what began the next or ended its session;
  `how` it ended, `completed`, `failed` (an error of the product's with no completion after it, that of a request it makes again aside), `ended` (its session ended first, or nobody heard its end) or `under_way`;
  `woke`, the signals it was handed, each `{ "number", "source", "kind", "key", "waited", "sender"? }` as the transcript names it and whether it waited ([ADR-0214](../../adr/decisions-and-notifications.md)), first among them the runner's own word where a `status` of the runner's began the turn,
  `{ "number": null, "source": "runner", "kind", "key": null, "waited": false }`, `kind` being `newer`, `product`, `back`, after a usage limit, `cut`, to go on with what was cut ([ADR-0321](../../adr/agent-sessions.md)), or, ahead of the end of its product's sign-in ([ADR-0261](../../adr/runner.md)),
  `sign_in` ([ADR-0237](../../adr/transcript-and-usage.md)), none where the product began it;
  `sender`, of a member's word (`source` `person`), whose it was by the signal's own record, `{ "is", "name" }`: `person` with their login, `agent` for another agent account with its handle, or `own` for a wake or a reset the account sent itself;
  of a wake of the board's (`source` `board`), whose act there it is of, whoever wrote the comment say; and left out of any other, where no member did it, and where that record is gone;
  the tools the account called and those its sub-agents called, a sub-agent's counted to the turn its call was made in, each as many as were heard of;
  `unknown`, what of the turn is not known, left out where all is ([ADR-0391](../../adr/transcript-and-usage.md)): `tools` and `subagentTools`, where the product does not say its calls, not all of them or not yet, and `end`, where the runner waited for it no longer and nothing told how it ended,
  or where its session ended first and its product, which works away, went on with it, so that `last` is the last that was heard of it and how long it took is not known;
  a word that is none of these is a later console's, and is passed over;
  and its tokens, each the product's own count, read from the facts its `status` carries and `null` where it carries none ([ADR-0265](../../adr/transcript-and-usage.md)):
  `read`, what its requests read over the turn, each reading the conversation whole; `cached`, how many of those were read from the product's cache, never answered above `read`; `written`, what its requests wrote; and `context`, the conversation as the last of them read it.
  A turn written by a runner before 0.7.0 says `read` and `context` alone.
  A turn stopped for a message is one here with the turn that message began, and `woke` names both: the product counts its tokens until the agent is done with all it was handed.
  `subagentsAfter` is where sub-agents went on after the turn ended and before the next began, `[{ "from", "to" }, ...]`, by the runner's moments, a stretch in which several ran once, and is left out where none did:
  with the turns' own, they are the time the account was at work ([ADR-0332](../../adr/transcript-and-usage.md)), which its Turns say in hours and as a share of the stretch, each moment counted once, and what is under way up to now while the account is shown at work.
  `conversation` is the account's as it stands, `null` before any session:
  `{ "since", "from", "sessions", "last" }`, since when it is counted, `begun`, `compacted` or `kept` (from the oldest of it the database keeps), through how many sessions, the one that began it and those that went on with it (`resumed`), and the last turn the product counted, `{ "at", "read", "context" }`, `null` where none was or none the asker reads.
  How large the conversation is is that turn's `context`, answered where the turn is of the conversation as it stands and `null` where it lies before the session that began the conversation or before its last compaction:
  the console tells which by the turn's place in the transcript, and a reader compares no `at` with `since`, which are two clocks, the runner's and, for a conversation that began, the console's ([ADR-0270](../../adr/transcript-and-usage.md)).
  The bytes of its text are not counted.
  The account's page reads it for its Turns, a page after another from the stretch's start ([ADR-0236](../../adr/transcript-and-usage.md)), and `console agent turns` a page at a time.
- `GET .../<id>/files/<file id>` answers the bytes of a picture, shown in place under its kind, with `nosniff` and a policy that runs nothing; `file.not_found` for an id that is not that session's, or of a picture that arrived before what the asker reads.

**Sealing.**
`POST /api/v1/agents/<handle>/sessions/<id>/events/<n>/seal`, for an administrator, signed in on the console's own pages or through their agent's token ([ADR-0021](../../adr/sign-in.md)), takes `{ "reason" }`, a line up to `MAX_SEAL_REASON_LENGTH`, and answers the event as it is from then on: its content replaced by who sealed it, when and why.
A supervisor who is no administrator is `auth.forbidden`, and so is an agent account that administers, of its own transcript: what it did stays for its supervisors to read, and another administrator seals it ([ADR-0180](../../adr/agent-accounts.md)).
An event sealed already stays as it was sealed, and one past thirty days is `transcript.event_not_found`, sealed in the database alone, as one of a month put away.
The bytes it held go with the seal: where the store refuses to let them go, nothing is sealed and the answer is `file.store_unavailable` (`503`, with `retry-after`), for the seal to be asked again.
The one way anything leaves a transcript, and on the record.

A run carries `sessionId`, the session of an agent account's runner it was begun in, or `null`: set by the console for a run the account's command begins while a session of the account is open.
