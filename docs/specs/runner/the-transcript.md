# The transcript

A page of [the runner's specification](../runner.md).

Built on the console's side ([rest/agent-transcript.md](../rest/agent-transcript.md#the-sessions-and-the-transcript)).
The runner reports every event of the driver, in order, as whole blocks ([ADR-0086](../../adr/transcript-and-usage.md)): `POST /api/v1/agents/me/sessions/<id>/events` with a batch, about once a second while there is something to send:

```json
{ "events": [
  { "n": 41, "kind": "tool_call", "at": "2026-11-10T14:02:15.120Z", "text": "git status", "data": { "tool": "Bash", "id": "toolu_01" } }
] }
```

- `n` numbers the events of the session from 1, one after another.
  The console answers `{ "last": 41 }`, the number of the session's last event now.
  An event whose number the session has already is left as it is, whatever is sent, so a batch may be sent twice; a batch out of order is `transcript.out_of_order`, and one that would leave a gap is `transcript.gap`, with the number expected in its words, so that whoever reads from a number on misses nothing: the runner asks the session where it stands and sends from there.
  A batch is at most 100 events and 2 MiB; nothing is added to a session that is over (`transcript.session_over`).
  The runner sizes a batch as it is sent, a text counted as JSON spells it.
  One the console still refuses as too large (`request.too_large`) is sent again in halves, never the same batch twice; an event that is too large alone has its text cut, with a word that says so, then goes without its facts, then is let go, so that nothing waits behind it.
- `kind`: `wake` and `person` (what the agent was sent, a signal's number in `data.signal`), `assistant`, `thinking`, `tool_call`, `tool_result`, `permission` (asked and how it was answered), `status` (the product compacted, which is `compacted: true` in its `data`, the model changed, the session began or ended, a turn completed,
  which is `turn: "completed"` in its `data` and what tells whoever reads the session as it happens that the agent is done, with `read`, `cached`, `written` and `context` where the product counted the turn's tokens, [ADR-0265](../../adr/transcript-and-usage.md)) and `error`.
  A turn whose product said no count, or counted nothing read, is written with none, never with zero ([ADR-0391](../../adr/transcript-and-usage.md)).
  A `person` or a `wake` the session ended on before the product took it carries `unread: true`.
- `text` is what a person reads, up to 256 KiB of UTF-8, and whatever the product said: markup, escapes and control characters are kept as they are and shown as text.
  What the agent said (`assistant`) is the one kind read otherwise, as Markdown rendered to elements, in which raw HTML stays text, a link leads only to the web and a picture named there is a link and is not fetched ([ADR-0141](../../adr/transcript-and-usage.md)); what is kept is the text as it came.
  Where a text holds characters that are not shown and that the console takes in no text of a member's ([rest.md](../rest.md)), the agent's page draws a small mark in the place of each run of them, the first by its code point and how many there are (`U+E0041 ×12`), so that whoever reads what an account was told sees that something stood there ([ADR-0358](../../adr/documents-and-files.md)).
  In a title, and past the two hundredth run of one text, it stands in brackets among the words.
  The escape that begins a terminal's colour (`[32m`) has no mark: what follows it stands on the page.
  The API and the command answer the text as it is kept.
  The console keeps the beginning in the row, up to 16 KiB cut between characters, and the whole on the month's shelf of the blob store where it is longer; an event read back says `whole`, the size of the whole, and `.../events/<n>/text` reads it.
- `data` is a small object of facts about the block: up to 32 of them, each a word, a number, a yes or no, or nothing, under a name of up to 64 characters, a word up to 1,000.
  Never nested, shown as text and never run.
  A line of the runner's own, a `status`, an `error` or a `permission` whose words are the runner's or its driver's and not the product's, names itself there ([ADR-0012](../../adr/pages.md)): `line` is one of a fixed list (`RUNNER_LINES`), `session_ended` or `limit_reached` say, beside the values its sentence needs, a moment as an ISO instant.
  The pages say it in their reader's language from those facts, by the pack's `agents.page.live.lines`, and the text says it in English for whoever reads the record another way.
  A page's sentence tells what the first line of the text tells: a reason of the runner's own (`why` of `no_session`), a command to type (`remove` of `other_browser_off`) and what was not done (`unread` of `update_told`) are facts of it.
  What the product itself said of why, or what leave was asked for, stands under the first line of the text, and is shown as it came.
  Some of these lines say that a turn is over though the agent is not done, and no word that it completed follows (`TURN_OVER_LINES`): one stopped for a message, whose next turn begins at once with it, one that failed, or one the usage limit ended.
  What the turn had called and not seen answered was cut there, and so were the sub-agents it started, but for one that goes on in the background: the page says of such a call that its end is not known, and the console no longer counts such a sub-agent as at work.
  `asking_again` is the error of a request the product makes again, by its own word, with `attempt`, which try it is, `null` where the product does not say: the turn goes on, and by that fact the console tells it from an error a turn ends with ([ADR-0332](../../adr/transcript-and-usage.md)).
  A line without the fact, an older runner's or a product's own word, one of another kind of event, and one a page has no sentence for or finds a value missing in, is shown by its text.
  An event a sub-agent made says so there ([ADR-0131](../../adr/agent-sessions.md)): `parent` is the id of the tool call that started the sub-agent, as that call's `tool_call` event carries it in `id`, and `subagent` what the call called the sub-agent, up to 80 characters, where the driver read the call:
  under the `claude` driver the kind of sub-agent the call names and what it says the sub-agent is for, the kind first (`Explore: Read src/ of acme/web`), so that two of one kind at once are told apart, or the one of the two the call names, or the tool where it names neither.
  An event of the session's own carries neither, and so does every event of a driver whose product does not say whose a line is.
  The `tool_call` that starts a sub-agent says so too ([ADR-0141](../../adr/transcript-and-usage.md)): `starts` is what the call calls the sub-agent, the same name its events carry as `subagent`, so that whoever reads the session knows of a sub-agent before its first event arrives; a call that starts none carries no such fact.
  A sub-agent that goes on in the background is answered for when it starts, and its record says two things more ([ADR-0161](../../adr/transcript-and-usage.md)):
  the `tool_result` of its call carries `background: true`, the answer being the product's word that the sub-agent was started and not what the sub-agent answered; and a `status` of the sub-agent's own (`parent`, with `subagent`) says when it ended and how, under `over`: `completed`, `failed` or `stopped`, and one without `over` that it was started again.
  A driver says each where its product does, the second of a sub-agent in the foreground too, around the answer of its call.
  The agent's page reads a sub-agent's events under the call that started it, as that call's steps, what it said among them folded as a thought is, and reads off the record how the sub-agent stands:
  done or failed by the call's `tool_result`, ended where a turn completed or the session ended before one came, at work otherwise, with how long it ran and how many tools it called; while a turn is under way it says how many are at work.
  One whose call's answer says `background` stands by its own word instead: at work until the `status` that says it is `over`, whatever turn completed meanwhile, then done, failed or stopped by it; ended where the session ended first; and at work again where it was started again, or said, thought or called something after that `status`.
  What became of a call it made is none of these: a sub-agent stopped in the middle of one says first that it ended.
  The page says how many are at work with no turn under way too, for as long as the session is open and its agent running.
  An event whose `parent` names a call the events read do not hold is shown where it stands, under the sub-agent's name; for what it says at the conversation's foot the page reads the events before those it shows, a few steps back at most, so that a sub-agent that has worked for long is counted there.
- `files` names the pictures of the block, up to 8, by the ids their upload answered: `POST /api/v1/agents/me/sessions/<id>/files`, a form with one part `file`, a PNG, a JPEG, a GIF or a WebP up to the bound on a file, answered `{ "id", "name", "size", "contentType" }`.
  The picture is kept as one handed in to the board is ([rest/runs-and-files.md](../rest/runs-and-files.md#post-runsidfiles-and-get-apiv1projectskeyfilesid), "A picture handed in"), without what is written beside its image, and `size` is of the bytes kept;
  one that cannot be read to its end is `file.unreadable_picture` (`400`), nothing of it kept, and the runner sends its event without it ([ADR-0278](../../adr/documents-and-files.md)).
  An event names its own session's pictures and nothing else (`transcript.unknown_file`); a session hands in at most 60 a minute (`transcript.too_fast`).
- Before an event leaves the machine the runner takes out of it every value of the account's secret store, as it is and in the encodings a value is commonly carried in.
  So goes every part of one the console holds an agent's words back for, by the same look ([rest/agent-secrets.md](../rest/agent-secrets.md#a-secret-in-what-an-agent-writes)): the key of an address, a password in a file of settings, either of them broken over lines.
  Whatever has the shape of a sign-in of the console goes with them, of whatever member, in the middle of a word too: `cns_`, a letter for what it is and the 43 characters the console makes each with. What the machine's command signs in with is in no store, and an agent may print it.
  So does every other credential that is one by its form alone, a private key's block or a token of a git host's, a cloud's or a messenger's, by the forms what an agent writes is looked through for ([rest/agent-secrets.md](../rest/agent-secrets.md#a-secret-in-what-an-agent-writes), [ADR-0398](../../adr/agent-secrets.md)).
  A token broken over lines goes whole. Where one ends a line, the first word of the next goes with it if it could be more of the token; the name of a setting, `PATH=` or `host: `, stays.
  So does the code of an invitation or of a sign-in that waits for approval, where it is written as one: in the address that carries it (`/setup/<code>`, `/connect/<code>`), beside `--code`, and as an answer's `code`. By its letters alone it is not known, since a task's key may have the same.
  A text a driver shows a part of, a tool's input above all, is cut after that and not before ([ADR-0131](../../adr/agent-sessions.md)):
  a session is handed what cuts (`cut`), which takes the values out of the beginning of the text, as far as the cut and one form of a value beyond it, and never shows the last characters it looked through, so that no part of a value stands at the cut and a megabyte of input is not read for a line of four thousand characters.
  What a sub-agent is called is cut so too.
  The end of what a product wrote on its standard error, which says why its process ended, is kept through what keeps the end of a text (`cutEnd`), the same from the other side:
  the last 4,000 characters, the values taken out of them and of one form before them first, and never the first characters looked through; the process keeps the last 16,000 and begins them with the mark of a cut (`…`) where it let the beginning go, and nothing of a value that what it kept begins inside is shown.
  The beginning of a value that a text cut by anything else ends in, of four characters or more, is taken out as well.
- **The transcript is sent beside the runner's loop, and a picture is waited for a minute** ([ADR-0252](../../adr/transcript-and-usage.md)).
  Every second the runner begins a sending where none is under way, and does not wait for it: the heartbeat goes on, and a signal is handed over, while a picture or a batch is on its way; a session's end waits for the sending under way.
  An event with pictures still to hand in begins a batch, so what came before it is not held back.
  The runner waits 60 seconds for the console to take one picture, and at a session's end 60 seconds for all that are left together: a picture not taken by then is let go, its event goes without it, and what waits behind it is sent.
  Its line names the picture and says why in the console's words, `a picture of session <id> was not kept, <name> (<kind>, <size>): the console refused it (request.too_large, HTTP 413: ...)`; where what answered was not the console, the status alone (`invalid_response, HTTP 504`); else that it was not taken within the wait, or that the session ended first.
  A picture the console did not take as it is, refused as a request (`request.*`) or as a picture it cannot read to its end (`file.unreadable_picture`, [ADR-0281](../../adr/documents-and-files.md)), too large for what stands before the console (HTTP 413),
  not taken within the wait, or not arrived in three tries while the console answered everything else, is remembered by a digest of its bytes, 256 of them at most, and for as long as the runner runs the same bytes are left out at once, with a line that says so (`was not sent ... the console did not take the same picture before`).
  A picture that did not reach a console that is away waits with the events and is sent when it is back, and one the console has is not sent twice.
- What waits while the console is away is kept in the runner's memory, up to 20,000 events and 64 MiB of them with their pictures.
  Beyond that the oldest are let go, and one `status` event in the place of the first says how many (`let_go` in its `data`), the numbers running on from it, so that the record has no hole nobody is told of.
  The runner says once that the transcript waits, and once that it is sent again; a session that ends with events the console did not take, being away or refusing them for the hour, is let go with them, and the runner's line says how many and why, since nothing of a session is sent after its end;
  a heartbeat the console does not take and a stream of signals that ends are said once the same way, for as long as they last.
  On Windows the runner's own lines are added to `runner.log` beside the task's definition, which the task's shell puts aside when it holds four megabytes, as `runner.log.1`, with three put aside kept and the oldest let go ([ADR-0132](../../adr/runner.md)): sixteen megabytes at most, whatever the runner writes and however long it runs.
  The log itself is moved first, to a spare name, `runner.log.0`, and the ones put aside are moved on only once that worked: a log that something reads and lets nobody move is added to as it is, with every log put aside left where it was, and is put aside at the first line after it is let go.
  A machine set up before this takes it when its files are written again (`console agent setup --refresh`, and the task started anew).

The console deletes none of it.
`GET /api/v1/agents/<handle>/sessions` lists the sessions, the newest first, and `.../sessions/<id>/events?after=` reads the events, a page at a time, for the account's supervisors and for the account, each event for as long as its age allows ([ADR-0230](../../adr/transcript-and-usage.md)):
a week from when it arrived for whoever does not administer, the account itself among them, thirty days for an administrator, and no longer through the console; `.../sessions/<id>/events/stream?after=` is the same as it happens, each `event` under its number, and an `end` with the session once it is over and everything of it was sent.
A run the account's command begins while a session is open names it (`sessionId`), so that what the agent did for a task is found in its transcript.

Everything of a session is kept under the month it began in, by the clock everyone shares: its events and its pictures in tables of that month, and the bytes on the month's shelf of the blob store, a table of the month where the database keeps the bytes and the prefix `transcript/<month>/` in a bucket.
The session's own row stays, and says `away: true` while its month is not with the database; its events then read as none, and an open session of that month takes nothing more (`transcript.away`).
A runner answered so says it in a line and sends no more of that session, and the account's next session is recorded as any other.
The worker puts a month away itself once every session of it ended thirty days ago, or, left open, was last heard from thirty days ago, its tables detached and kept in the database ([ADR-0231](../../adr/transcript-and-usage.md),
[ADR-0230](../../adr/transcript-and-usage.md); [deploy/README.md](../../../deploy/README.md#the-transcript-of-a-month-that-is-past)).
[deploy/README.md](../../../deploy/README.md#the-transcript-of-a-month-that-is-past) says how a month is put away and brought back.

An administrator seals an event that must not be kept, `POST /api/v1/agents/<handle>/sessions/<id>/events/<n>/seal` with `{ "reason" }`: its text, its facts and its pictures are replaced by who sealed it, when and why, its bytes are taken off the month's shelf where no other event of the month says the same, and its number, its kind and its time stay.
The bytes go with the seal: where the store will not let them go, the event stays as it was, unsealed, and the answer says that the files could not be reached (`file.store_unavailable`), for the seal to be asked again.
The session's row notes which of its events were sealed, which a month that was put away is held to when it is back ([ADR-0103](../../adr/transcript-and-usage.md)).
Nothing else of a transcript changes, ever.
