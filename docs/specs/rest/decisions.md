# Decisions

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `GET /api/v1/projects/<key>/decisions?open=&task=&limit=&offset=`

`{ "items": [decision, ...], "more": boolean, "total": number }`: the project's, the ones that wait first, newest first within each, a page at a time as the tasks are (`limit`, `offset`, `more`), with `total`, how many the listing holds over all its pages, for a page that turns the record a page at a time and says which it shows;
`open=true` keeps only those that wait, `open=false` only those answered, the record, `task=<id>` only those about one task, and `through=true` adds `through`, as it does to the tasks.
A decision carries its `question`, `body` (Markdown: the context it rests on), `options` (each an `id` and a `label`, and the `key` the raiser gave it, if any, for a program to read the answer by;
the last carries `own: true` when it is the person's own answer, written instead of choosing, and the options given carry no `own`), while it waits `revision`, how often what it asks was changed since it was asked, and nothing where it never was,
`cost` where it is for [what costs money or cannot be undone](#what-costs-money-or-cannot-be-undone), `taskId` and `taskNumber` (or `null`), `raisedBy`, `decider` (whom it is for, [ADR-0042](../../adr/decisions-and-notifications.md):
the raiser, unless another person of the project was named;
the first of them where several were) and `deciders` (everyone it is addressed to, in the order named, [ADR-0057](../../adr/decisions-and-notifications.md):
each finds it among their decisions, any of them may answer, and the first answer ends it), `run` (the `id` and `agent` of the run that raised it, when an agent asked, or `null`), `files` (the files put on it when it was raised, [ADR-0055](../../adr/decisions-and-notifications.md):
each an `id` and the `file` as a comment's is, `name`, `size`, `contentType`, `sha256`), `answer`: `null` while it waits, else the chosen `option`, a `note` or `null` (the rationale given with it), `by`, `at` and `agent` (the agent the answer came through, when the person's agent wrote it in their name, or `null` when they answered themselves;
[ADR-0056](../../adr/board.md)), and, on one decision an agent account reads by its id or writes on, `supervisor`, whether whoever gave it, where that is another, supervises that account as it reads ([ADR-0260](../../adr/decisions-and-notifications.md));
and `outcome`, what followed, in Markdown, or `null` until someone writes it, with `outcomeBy`, `outcomeAgent` and `outcomeAt`, who wrote it, through which agent, and when (each `null` until then), and `outcomeSupervisor`, as the answer's `supervisor`.
Context, rationale and outcome make the decision a record ([ADR-0009](../../adr/documents-and-files.md)); a link in any of them to a document's path is kept both ways, so that the document says the decision refers to it.

## `POST /api/v1/projects/<key>/decisions`

Takes `question`, `options` (two to `MAX_OPTIONS`, each a `label` and optionally a `key`, a lowercase word spelled as a plugin's key is and given once, which the `decision.answered` event carries back as `optionKey`, so that a program reads the answer without comparing labels), and optionally `body`, and either `taskId` or `runId`;
as JSON, or, with files put on the decision ([ADR-0055](../../adr/decisions-and-notifications.md)), as a form (`multipart/form-data`) whose part `decision` says what the JSON would, with a part `file` for each file, each checked as a file handed in is, at most `MAX_FILES_PER_DECISION` of them and together at most `MAX_FILE_BYTES` (`request.too_large`);
the whole form is read and found good before any byte is kept, and a picture among the files is shown where the body names it as `![words](its name)`, the rest after the body.
`deciderId` names whom the decision is for ([ADR-0042](../../adr/decisions-and-notifications.md)):
a person who may work in the project, as a worker of a task must (`decision.invalid_decider` otherwise), or, where a plugin raises it, anyone active of the workspace ([ADR-0068](../../adr/decisions-and-notifications.md)); left out, the asker, which from a run is the person the agent works for.
An agent account that names nobody asks whoever answers for it, and never itself: its manager where they may work in the project, else every supervisor who may, up to `MAX_DECIDERS`; its own again only where it has none, as where it administers alone.
`deciderIds` names several in its place ([ADR-0057](../../adr/decisions-and-notifications.md)), each once in the order given and each able to work in the project, up to `MAX_DECIDERS` (`decision.too_many_deciders` beyond it): every one of them finds the decision among their own, any of them may answer, and the first answer ends it.
Anyone of the project may still answer, but for [what costs money or cannot be undone](#what-costs-money-or-cannot-be-undone), which `cost` says.
Options are numbered from `1`.
From a run, which must be the asker's and open (`decision.invalid_run`), the decision is about the run's task, `taskId` is not looked at, and the run waits (`status: waiting`) until the answer.
With `taskId` and no run, the decision is about that task of the project (`decision.invalid_task` otherwise) and nothing waits but the question:
the task stays in its state with the decision in its `openDecisions`, which is how whoever judges a task that is up for review asks a person about it, on the task's page or with `console ask --task` ([ADR-0255](../../adr/runs-and-reviews.md)).
Whoever may work in the project raises either.
Answers `201` with the decision and writes a `decision.raised` event, with the `agent` when a run asked and, when files came, how many as `files`.

## `GET .../decisions/<id>?wait=` and `POST .../decisions/<id>/answer`

One decision.
With `wait=<seconds>` (`0` to `600`) the request is held while the decision waits, up to the server's own bound (50 seconds), and answers the decision as it stands then: how an agent learns the answer at once, woken through the database's own channel, without asking again and again.
A decision answered already, or a wait of `0`, answers at once.
A wait may end sooner with the decision still waiting, where the process ends or has the workspace's place for another ([ADR-0360](../../adr/workspaces.md)): whoever waits asks again, and so after a `503` once its `retry-after` is over.

The answer takes `option` (the id of one of its options) or `own` (the person's own answer, where none of the options is it: one line, up to `MAX_OPTION_LABEL_LENGTH`, as an option is worded; `request.invalid` with both or with neither), and optionally a `note`.
An answer of the person's own becomes one more option of the decision, numbered after the ones given and marked `own: true`, and the one chosen, so that the answer names an option either way and every reader finds its label.
An answer names what it is to by `revision`, the decision's as whoever answers read it, `0` where it had none: where the decision asks something else by now, it is `decision.changed_meanwhile` (`409`), nothing is kept, and `error.decision` is the decision as it asks now ([ADR-0055](../../adr/decisions-and-notifications.md)).
The console's pages always send that of the text an answer was chosen under, which may have been drawn anew before it was sent, and where they are refused they show what is asked now.
`console answer` always sends it too: the number its `--revision` names, else `0`, so that whoever read the question before it was first changed is refused as well.
An answer without one is to whatever the decision asks as it arrives: that of an older page or a client of one's own, and of a plugin, which answers for a person at a messenger and cannot say which text they read there.
A decision is answered once; the answer records who gave it, the agent it came through (`agent`: the token's name when an agent wrote it in the person's name, `null` when they answered themselves;
[ADR-0056](../../adr/board.md)) and when, writes a `decision.answered` event with the label of the option (`option`) and, where the raiser gave one, its key (`optionKey`), and lets a run that waited go on (`status: running`), unless another decision of its still waits.

## What costs money, or cannot be undone

What an agent account may not do on its own word ([ADR-0374](../../adr/agent-conduct.md)), it asks as a decision with `cost`: one line, up to `MAX_OPTION_LABEL_LENGTH`, how much and for what, or what cannot be undone.
The one word serves both, since the same members answer both.

- **Who answers it**: whoever supervises the account, its manager, whoever is above them and the administrators ([ADR-0084](../../adr/agent-accounts.md)), and whom they named for that in its settings (`costs`, [runner/settings.md](../runner/settings.md)), each as they may work in the project.
  It is asked as the answer arrives and not as the question was raised: one named no longer, or no longer in, answers nothing, and neither does one who reports to the account by then and does not administer.
  Anyone else, the account that asked among them, is refused with `decision.for_supervisors` (`403`), whose `error.decision` is the decision with whom it waits for; what they know of it they say in a comment.
- **Whom it is for**: with nobody named, the account's manager and those named in its settings, as far as they may work in the project, and where none of them may, every supervisor who does, up to `MAX_DECIDERS`.
  `deciderIds` names among those who answer it, and anyone else is refused as above.
  Where nobody who answers it may work in the project it is refused too, with no `error.decision`: the account's manager is added to the project.
  It is addressed anew by the account that asked and by those who answer it, and its `body` is changed by them alone: anyone else is refused as above, since the account reads that text as what was approved.
- **Where who answers it changes** while it waits, as the account's manager or its `costs` do, or a member leaves the workspace or the project, is erased or administers no longer, it goes on to somebody who can answer.
  Whom it is for and who answers it no longer is taken off where another it is for still does.
  Where none does, it is addressed to those it would be asked of now, who are told of it as at the asking; with nobody of these in the project, to the first who joins it.
  Whoever is taken off finds it among their decisions no longer and is told nothing; a `decision.addressed` event with no `actor` says whom it is for, and its `decidersAdded` who was asked anew.
  Somebody who comes to answer it, or joins the project, changes nothing of whom it is for while one of these can answer.
  The change itself does this, for every question that waits, or is not made; in an archived project they stay as they are until it is restored.
- **What it says**: `cost` is `for`, the line, and, while it waits and to a member who reads it, `mayAnswer`, whether they answer it.
  On its answer, `supervisor` is what it is on any: a member named for the account's costs is no supervisor of it, and the wake and the command say of them that this was theirs to answer.
- **An answer given elsewhere**, at a messenger say, the account that asked writes down with `by`, the id of whose it is: somebody who answers it, in the project or not, since a supervisor's word counts where it is given.
  A supervisor who leaves this one question to a colleague makes that colleague's word their own: `by` is the supervisor, and the `note` says whose word it was.
  The answer is theirs then, `by`, with the account's name as its `agent`, and the `decision.answered` event carries `personId` and `login` of whose it was.
  The console has the account's word alone for whose it was, so that member is told, under the kind `agent`, wherever the decision is and whatever project they turned off; nobody else it was for is.
  `by` of a decision with no `cost`, or from anyone but the account that asked, is `decision.not_yours_to_relay` (`403`).
- **Where its supervisors are gone** it waits for nobody for good: an administrator is a supervisor, and an account that administers and has nobody over it who is in answers for itself.
- **From anyone but an agent account** `cost` is `request.invalid`: what a person's own agent spends is that person's.
  A question asked without it, of before 0.9 say, is anyone's of the project to answer.

## `PUT /api/v1/projects/<key>/decisions/<id>/deciders`

Addresses a decision that waits anew ([ADR-0096](../../adr/decisions-and-notifications.md)): takes `deciderIds`, one to `MAX_DECIDERS` people, each once in the order given, who take the place of those it was for; to add someone, those it is for are named again with them.
For anyone who may work in the project, with a session from the console's own pages or a token, as its answer is; one with a [`cost`](#what-costs-money-or-cannot-be-undone) for whoever may answer it, and among them alone.
Each person named must be able to work in the project, as at its raising (`decision.invalid_decider`).
An answered decision stays as it was addressed (`decision.answered`), and a plugin's as the plugin addressed it (`decision.plugin_addressed`).
Answers the decision, whose `decider` and `deciders` say whom it is for now; who raised it, what it asks and the run that waits are as before.
Writes a `decision.addressed` event with the `question`, the logins of everyone it is for now (`deciders`) and the ids of those named anew (`decidersAdded`); the same people in the same order write nothing.
Those named find it among their decisions from then on, and those left out no longer do.

## `PATCH /api/v1/projects/<key>/decisions/<id>`

Grows the record: takes any of `body` (the context) and `outcome` (what followed; empty clears it), for anyone who may work in the project, with a session from the console's own pages or a token.
What was asked is changed by nobody once it is answered: another `body` than the one it has is `decision.answered` (`409`) from then on, and what else is to be decided is asked anew; `outcome` is taken answered or not ([ADR-0055](../../adr/decisions-and-notifications.md)).
While it waits, the `body` of one with a [`cost`](#what-costs-money-or-cannot-be-undone) is for the account that asked and for whoever may answer it alone (`decision.for_supervisors`, `403`).
What followed records who wrote it, through which agent, and when (`outcomeBy`, `outcomeAgent`, `outcomeAt`; [ADR-0056](../../adr/board.md)), and clears with it.
Writes a `decision.updated` event naming the `fields`; a patch that changes nothing writes nothing.

## `GET /api/v1/decisions?open=&raised=&limit=&offset=`

`{ "items": [{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "decision" }, ...], "more": boolean, "total": number }`:
the decisions addressed to the asker ([ADR-0042](../../adr/decisions-and-notifications.md)), alone or among others ([ADR-0057](../../adr/decisions-and-notifications.md)), a plugin's wherever it is,
in a project the asker may see or not ([ADR-0068](../../adr/decisions-and-notifications.md);
the project's key, name and mark come with one from elsewhere, and nothing else of it), and a person's own while the asker is in its project ([ADR-0077](../../adr/decisions-and-notifications.md)), a page at a time as the tasks are (`limit`, `offset`, `more`, and `total`, how many the filter keeps, every page of it:
[ADR-0275](../../adr/live-pages.md)): the ones that wait first, the longest waiting first among them, then the answered, newest first, as the record;
`open=true` keeps only those that wait, and `open=false` only the answered, the last answered first, as a project's listing keeps them, each counted by itself in `total` ([ADR-0291](../../adr/decisions-and-notifications.md)); and `raised=true` answers instead the decisions the asker raised, through their agent or themselves, for someone else, held to the same.
Each decision comes with the project it belongs to, as the plate's things do, so that a page says and links it.
What a person's own page of decisions reads, each part as a list of its own, what waits of each kind with `open=true` and the record as the answered of both with `open=false`; and `console decisions --mine` and `--raised`, which read the one list, or with `--open` what waits.

## `GET /api/v1/decisions/<id>?wait=` and `POST /api/v1/decisions/<id>/answer`

One decision by its id, wherever it is ([ADR-0068](../../adr/decisions-and-notifications.md)): `{ "project": { "key", "name", "color", "symbol", "glyph", "icon" }, "decision", "mayAnswer" }`, for whoever it reaches: anyone who may see its project;
and, for a decision a plugin raised, from outside its project, the people it is addressed to, the person who raised it,
a requester who raised it through the plugin's command in a board project they may not see as much as anyone ([ADR-0080](../../adr/plugin-permissions.md)), and whoever manages one of the people it is addressed to, directly or up the reporting line.
A person's own decision is its project's: out of the project, those it is addressed to and the person who raised it reach it no more ([ADR-0077](../../adr/decisions-and-notifications.md)).
A member whose answer an agent account [wrote down](#what-costs-money-or-cannot-be-undone) reaches that one wherever it is, since the answer stands in their name, for as long as they answer for what that account asks; where nothing else lets them read it, it comes without what followed (`outcome` and who wrote it, all `null`).
`wait` holds the request as the project's route does.
`mayAnswer` says whether the asker may answer it: anyone who may work in the project, of one with a [`cost`](#what-costs-money-or-cannot-be-undone) who answers that, and for a plugin's, those it is addressed to and the managers above them; the raiser reads alone.
`POST .../answer` takes what the project's route takes and writes the answer for whoever `mayAnswer` is true for (`auth.forbidden` otherwise).
A decision out of the asker's reach is `decision.not_found`, not told apart from one that is not there; nothing else of a project the asker may not see opens through it.

## `GET /api/v1/decisions/<id>/files/<file id>`

The bytes of a file put on a decision ([ADR-0055](../../adr/decisions-and-notifications.md)) at the decision's own address, for whoever the decision reaches as `GET /api/v1/decisions/<id>` has it, in a project they may see or not ([ADR-0068](../../adr/decisions-and-notifications.md)),
with a session or a token: what the pages read a decision's attachments and the pictures its context names at, on the person's own decisions and at `/decisions/<id>`, where the decision may be of a project the person may not see.
Answered as the project's address for files answers: the same `content-length`, `content-disposition`, types and policy.
Only a file of that decision: another file of its project, a decision out of the asker's reach, one that is not there and an id that is no id are each `file.not_found`, told apart by nothing.
