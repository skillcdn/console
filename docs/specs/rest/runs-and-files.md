# Runs and their files

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## `POST /api/v1/projects/<key>/runs`

Takes `taskId` (a task of the project; `run.task_not_found` otherwise), and optionally `agent` (what people see on the run, `MAX_AGENT_LENGTH`; left out, the name of the token presented, or the person's login on a session).
The run begins: the task becomes the asker's and `in_progress`, and the board is told (`run.started`).
A run open on the task is taken over ([ADR-0020](../../adr/runs-and-reviews.md)):
it ends as `abandoned`, with the summary `Taken over.`, and the board is told by whom (`run.taken_over`, by the one who took over, with the `agent` that was at it), since the console cannot tell a run still at work from one whose agent is gone.
A task that is `done` or `dropped` cannot be taken (`run.task_closed`).
Answers `201` with the run, whose `id` the rest take.

## `GET /api/v1/projects/<key>/runs?task=&open=&person=&mine=&limit=&offset=` and `GET .../runs/<id>`

`{ "items": [run, ...], "more": boolean }`: the project's runs, newest first, a page at a time as the tasks are (`limit`, `offset`, `more`);
`brief=true` answers the same page with every run without its `reports` and with `reportCount`, how many it has, counted and never read, for what lists runs and shows no report;
`task=<id>` keeps those on one task, `open=true` those not over (`running` or `waiting`) and `open=false` those over.
`person=<member id>` keeps the runs for one member, whichever of their agents began them and whoever asks, among the runs the asker may list anyway;
`mine=true` the asker's own: with a token, the runs begun with that token, which is one agent's; on a session, the runs for the person.
The two together are `request.invalid`.
A run is one agent's work on one task for one person: `taskId` and `taskNumber` (the one people say), `person` (whom the agent acts for), `agent` (what it calls itself), `status` (`running`, that is open, `waiting` for a decision, `finished`, `failed`, `abandoned`), `startedAt`, `endedAt` or `null`, `lastHeardAt` (when the agent was last heard from through the run:
its start, then its latest report, hand-in or question; the console knows nothing of an agent but what it sends, and claims nothing more, [ADR-0020](../../adr/runs-and-reviews.md);
a run `running` and not heard from for twelve hours, or the hours the deployment sets, which after the answer to a decision it waited for are counted from the answer, is ended by the console as `abandoned`, its `summary` saying so and `run.ended` naming no actor and `reason: "unheard"`, while a run `waiting` for an answer waits on, [ADR-0041](../../adr/runs-and-reviews.md)), `summary` (Markdown,
what the agent said at the end, or `null`), `reports` (each `id`, `body` in Markdown, `createdAt`; oldest first), `artifacts` (each `id`, `kind`, `url` for a link or `null`, `label` or `null`, `file` for a file or `null`, and `createdAt`; a file is its `name`, `size` in bytes, `contentType` and `sha256`), and `waitingFor`, the id of the decision the run waits for, or `null`.

## `POST .../runs/<id>/reports` and `POST .../runs/<id>/artifacts`

How the work goes, and what was made.
A report takes `body` (Markdown, `MAX_BODY_LENGTH`, not blank) and tells the board (`run.reported`, with the first words as `excerpt`); a link takes a `url` and optionally a `label` (`run.handed_in`, with the label or the link's first words).
The `url` is over https, or over http where it is an address of the console itself (of `PUBLIC_URL`'s origin), as a console on one machine is served; an address with a backslash in it or a name before an `@`, which a browser reads as the console's and another client as another machine's, is none of its own.
No `url`, here or among a task's `links`, holds a control or an invisible character, which a terminal would run and a reader not see; written in percents it is taken.
Both answer `201` with the run.
Only the run's person adds to it (`run.not_yours`), only while it is open (`run.over`), and only so many (`run.too_many_reports`, `run.too_many_artifacts`, counting links and files together).

## `POST .../runs/<id>/files` and `GET /api/v1/projects/<key>/files/<id>`

A file handed in, as the parts of a form (`multipart/form-data`): the part `file` carries the bytes, with the file's name and its media type; the part `label` is optional.
The name is one line without a path (`MAX_FILE_NAME_LENGTH`), the file is not empty and at most `MAX_FILE_BYTES` (`request.too_large`), and a media type that is not one, or none, is `application/octet-stream`.
Where the deployment bounds what one project's files hold together (`PROJECT_FILE_BYTES_AT_MOST`), a file that would take the project over it, counted with every file handed in, put in a comment or on a decision, or attached to a page, is `project.too_many_bytes` (`409`) and nothing of it is kept; a comment's files, a decision's files and a page's file are held to the same bound.
Where it bounds what the files of every project hold together ([deploy/README.md](../../../deploy/README.md#what-a-workspace-may-hold)), a file that would take the workspace over it is `workspace.too_many_bytes` (`409`) the same way.
The bytes are kept under their SHA-256, so the same file handed in twice is kept once; the artifact on the run is `kind: "file"` with `file` filled in and `url` null.
Answers `201` with the run and tells the board (`run.handed_in`, with the label or the file's name).
The same rules as for a link: the run's person only, while the run is open, and only so many.
A picture among the files is shown on the task's page small, and large when pressed, and a report that names it as `![words](its name)` shows it where the words are.

**A picture handed in** ([ADR-0263](../../adr/documents-and-files.md)).
Wherever a member's file reaches the board's files, on a run, in a comment, on a decision, on a page, as a project's image, for a plugin's command or with a signal to an agent account, a PNG, a JPEG, a GIF or a WebP, told by how its bytes begin and never by its name or its media type, is kept without what is written in it beside the image:
the camera's data and the editor's, which say where it was taken, when, on what and by whom, its words, a smaller copy of it, and whatever follows its end.
The image is kept byte for byte, with its colour profile, the density of its pixels and how it is turned: the parts its kind's layout names as the image, none longer than the layout gives it, so that nothing rides behind one ([ADR-0268](../../adr/documents-and-files.md)).
How it is turned is the one thing kept of its camera's data: where that data says the picture is turned, a camera's data of that one entry is written in its place, for a JPEG, a WebP and a PNG alike, and none where the picture is upright or the data cannot be read.
What is kept of each kind is a list in the code (`apps/console/src/picture-bytes.ts`), an animation's frames with how it loops and what makes a picture clear among it.
The `size` and the `sha256` answered are of the bytes kept, never more than were sent; a bound on what a project's or a plugin's files hold counts the file as it was sent.
A file that begins as one of the four and cannot be read to its end is `file.unreadable_picture` (`400`), and nothing sent with it is kept.
Any other file is kept as it was sent, a picture of a kind the console does not show in place, a HEIC, an AVIF or a TIFF, and a document that names its author among them.
A picture a session's runner hands in for the transcript is kept the same way, and one that cannot be read to its end is refused alone, its event kept without it ([ADR-0278](../../adr/documents-and-files.md); [the transcript](../runner/the-transcript.md)).

The bytes of any file of the project, handed in by a run, put in a comment or on a decision, or attached to a page, are read back at `/api/v1/projects/<key>/files/<file id>`, the project's one address for files, by whoever may see the project, with a session or a token:
`content-length` and `content-disposition` name the file, the few kinds a browser may show in place (pictures, plain text, Markdown, CSV, JSON) are answered with their type and `inline`, and every other kind as `application/octet-stream` and `attachment`, never sniffed (`x-content-type-options`) and under a policy that runs nothing (`sandbox`).
An id that is a link's, or nothing, or another project's, is `file.not_found`.
A file put on a decision is also read at the decision's own address, `GET /api/v1/decisions/<id>/files/<file id>`, by whoever the decision reaches, in the project or not.

**A picture's preview** ([ADR-0287](../../adr/documents-and-files.md)).
Every address that serves a file, the project's, a decision's, a page's, a signal's and a session's pictures, takes `?preview=<size>`, a size of `PREVIEW_EDGES` (512, 1024, 1600, 2048), and answers the picture drawn again by the console, its longer side the size at most and its bytes within `previewBytesAtMost` of it:
upright, with its colour profile and nothing else written beside its image, a PNG or a JPEG read off its bytes and answered under that type, `inline` under its name with that ending, with `nosniff`, the policy that runs nothing, the address's own caching, and `x-preview: <size>`.
A PNG or a JPEG already within the size and the bytes is answered as it is kept.
A PNG is drawn as a PNG where that is within the bytes and else as a JPEG, a JPEG as a JPEG, over white where the picture was clear and at a lower quality until it is within the bytes; an animated PNG's preview is drawn from its default image.
The address finds the file and decides the asker may read it before anything is read or drawn, as without a size.
Where none is drawn, the file itself is answered as it would be without one, with `x-preview: none` and `x-preview-reason`: `unsupported`, a file that is no PNG or JPEG by its bytes, a WebP and a GIF among them;
`too_large`, a picture its header says would take more to draw than the console gives one, a side past `PREVIEW_SIDE_AT_MOST` pixels or more bytes to decode it and write its preview than `PREVIEW_WORK_BYTES`, reckoned from its width and its height before a byte of its image is decoded;
`busy`, too many being drawn just now, `PREVIEW_WAITING_AT_MOST` waiting while one is drawn or `PREVIEW_WAITING_PER_ASKER` of them the asker's, two askers of the same preview waiting for one drawing, or `PREVIEW_WAITING_BYTES` of pictures waiting in the whole process, which refuses nobody in a workspace that has none waiting; `failed`, one that could not be drawn, not tried again for ten minutes.
The bounds are declared in `previews.ts` and `thread.ts` of `apps/console/src/previews/`.
A size outside the list is `request.invalid` (`400`).

## `POST .../runs/<id>/end`

Takes `status` (`finished`, `failed` or `abandoned`) and optionally a `summary` (Markdown, `MAX_SUMMARY_LENGTH`: what was done and what is left), ends the run (`run.ended`), and answers it.
No run leaves a task at work behind it ([ADR-0114](../../adr/runs-and-reviews.md)):
a finished or a failed run puts a task that is `in_progress` up for review (`in_review`), where a person looks at what the run ended with, and an abandoned one puts it back in the state the take found it in, which a run that took another over keeps from that one, `ready` for a run from before the state was kept; a task a person moved meanwhile, and one another run is open on, is left where it is.
The move is `task.moved`, by whoever ended the run; it names the run (`runId`) and, where it puts the task up for review and the run ended with words, the first of them (`excerpt`), so that whatever tells of the move elsewhere says what was left for the judge (a move made by hand names no run).
Whoever judges the task, its reviewer or else its owner, is told that it is up for review, with the words the run ended with ([ADR-0215](../../adr/runs-and-reviews.md), [runner.md](../runner/the-boards-wakes.md)).
The run's person ends it, as `finished` or `failed` from their agent; `abandoned` is a person giving up on a run that will not come back: their own, or anyone's as an owner of the project, signed in or through their agent (`run.not_yours` otherwise);
the console gives up on a run itself when it has not heard from it for twelve hours ([ADR-0041](../../adr/runs-and-reviews.md)), and the task it gives back so is moved by nobody and wakes no agent account.
A run that is over is `run.over`.
