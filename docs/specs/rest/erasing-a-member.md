# Erasing a member

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

A member goes in two steps ([ADR-0406](../../adr/workspace.md)).
**Taking out** (`PATCH /api/v1/people/<id>` with `status: "deactivated"`) keeps everything: their role, projects, teams, tokens and settings, an agent account's secrets, messages, transcript and desk, and what they wrote.
Taken back in, they go on where they were.
Only a decision for a cost that waits for them goes on to somebody else who can answer it ([decisions](decisions.md#what-costs-money-or-cannot-be-undone)).
**Erasing** is for good, and begins seven days after it was asked for.

## `POST /api/v1/people/<id>/erase`

Erases a member who was taken out, for good ([ADR-0352](../../adr/workspace.md)), and answers `{ "person", "erasedAt", "stands", "sessionsLeft", "monthsAway", "namesLeft", "linesLeft" }`: the member as they are read from now on, when they were erased, and how the erasure stands.

It reads `{ "now"? }`.

- `{}` asks for it and erases nobody yet: `stands` is `waiting`, `erasedAt` is `null`, and the member's `eraseAt` says when they are erased, `ERASURE_WAIT_DAYS` (seven) after.
  Until then nothing of theirs is changed but that. The people an administrator reads carry `eraseAt`; nobody else is told.
  Asked again, it stays on the day it was.
  It writes `person.erasure_asked` with `login`, `personId` and `until`, which the feed answers to whoever administers alone, as it does `person.erasure_called_off`.
- `{ "now": true }` begins at once, whether or not they waited.
  It is for whoever runs the whole console, since nobody is left the time to call it off: in a console of one workspace its administrators, and in a deployment of several an administrator of the workspace who operates the deployment too ([ADR-0367](../../adr/workspaces.md)).
  They have it signed in themselves: in a browser, or with what was let in from their own browser, a token of theirs or an agent account's own command; never with a sign-in somebody else made for an agent account, for an environment or for the console's runner, whoever the account is.
  Anyone else who asks is answered `person.erase_now_forbidden` (403), and an administrator asks for it with the seven days.
  `GET /api/v1/me` says `erasesAtOnce` to whoever may.
  An operator is known by the account they sign in with, at the same provider, once they signed in at the operator's pages; a login alone makes none.
  Where the control database does not answer within a second, nobody is one; the erasure asks it anew each time.
  `GET /api/v1/me` waits a fifth of a second for it, and after one that was not answered leaves `erasesAtOnce` out for fifteen seconds without asking, so that no page waits.

On its day the worker begins it by itself, within minutes, as whoever asked for it, though they may have left by then.
None is begun in a workspace that is suspended or closed: its time stands still, and served again it has the days that were left ([ADR-0407](../../adr/workspace.md)).
One it finds more than an hour late waits a day more: the console was off meanwhile, or its database is a backup's, and somebody may have called it off since.
That is done once: found late again, as on a console that is not always on, it begins.
Every plugin that hears the console is told of an erasure as it happens (`console:person.erased`), when there is something for it to remove; that one was asked for or called off, a plugin that reads the directory (`people:read:all`) hears and no other.

For an administrator, signed in or through their agent's token, a person or an agent account alike ([ADR-0180](../../adr/agent-accounts.md)).
Nobody erases themselves, and an agent account erases nobody who is above it in its reporting line as it stands, whatever their role (`auth.forbidden`); an administrator who stands nowhere in it, it may, as it may take their role.
What holds whatever it does before is that of its own manager, whom it cannot name anew: whom its manager reports to is an administrator's to change, its own too where it administers.
A member who is no administrator is answered `auth.forbidden` too.
A member who is in is refused (`person.still_in`, 409): they are taken out first, `PATCH /api/v1/people/<id>` with `status: "deactivated"`, which is where the workspace keeps an administrator (`person.last_admin`).
One an organization let in is taken out by the organization while the deployment names it, and by an administrator as anyone else once it names none.
An id nobody has is `person.not_found`, which every other change of an erased member answers too.

## `DELETE /api/v1/people/<id>/erase`

Calls an erasure off while it waits, and answers the person: still out, with everything that was kept.
For any administrator, whoever asked for it; of a member who is erased already it is `person.not_found`.
It writes `person.erasure_called_off` with `login` and `personId`, and nothing where none waits.
A listing made for their login calls it off as this does, with the same event ([People and teams](people-and-teams.md)): an administrator's word to let them in takes them back.
Whoever comes back in ends it too, by `status: "active"`, or by the directory or the organization that lets them in again.

## How an erasure goes

Erasing is a job of short steps, each a transaction of its own, so that nobody else waits for it however much there is.
The first erases the member: their row, and what was theirs alone.
From then on no list, no page and no name finds them, and nothing they send is taken.
The steps after it take their login, their handle and the names of their agents out of the feed, the console's own messages and the rows that kept them, and remove an agent account's sessions with the bytes of their long texts and pictures, and the bytes of the files that were sent to it.
The request goes on with them for about three seconds and answers how it stands; the worker does the rest by itself, a minute at a time at each of its passes, so that nobody has to ask again.
In a workspace that is suspended or closed meanwhile one that was begun goes on all the same.
Until the feed is read through, a line of it from before may still show the login they had.

- `stands` is `waiting` until the erasure begins, `going` from then on, and `gone` once nothing of the member is left that the console removes.
- `sessionsLeft` counts the sessions of the agent account still to be removed; it is `0` for a person.
- `monthsAway` names the months of the account's records whose tables are no longer in the database: of those the session's row alone is removed, and whoever keeps the months removes the rest.
  A month detached and still in the database is reached.
  The months are kept on the anchor's row, written with the removal of the session's row, so that every later asking names them.
- `namesLeft` is `true` where words the console wrote, or what a plugin's command was asked with, were left as written with a name in them that may be the member's: another member carries it, or nothing tells it from a longer word (below).
- `linesLeft` names the lines the workspace says to whoever is not in, `signInNote`, `signInLink`, `contact` and `policyLink` ([The workspace](workspace.md#patch-apiv1workspace)), that held a name or the address of the member as they were erased.
  The console finds the letters and not whom they mean, so each is for an administrator to look at: a name may be a word too, or somebody's whom the console does not know.
  Anyone may read those lines, and the console rewrites none: an administrator does where one means the member, and one that was changed since is not in the list.
  A line is in it where it holds their login, their handle, their address or the name they were shown by, in any case and as a whole word: with no letter, digit or mark beside it of a script that writes its words apart, Hangul aside, which puts a particle to a name.
  A login, a handle or a name that another member who is in goes by, as any of the three, is not looked for, nor is a part of one where the whole stands (`minji` in `Kim Minji`), and neither is one of one character.

A store or a database that fails there is no failure of the request: the member is erased, the answer is `200` with `stands: "going"`, and the next pass tries again.
Asked again of a member erased already, it writes no event, goes on for its few seconds, and answers how the erasure stands then, with the same `person` and `erasedAt`.
Nobody finds an erased member by a name, so the `id` is what a later asking names them by.

A request of the member that was under way when they were erased is refused by what would have written it, as their next request is: `auth.required` (401) once they are erased, `auth.deactivated` (403) once they are taken out.
Nor does anything else write a row that is kept for a member once they are erased, whoever asks for it: a role granted to them is refused (`plugin.invalid_args`, 400), and a plugin that goes on naming them in a notice, by the id it knew them by, shows it to nobody.
Nothing is written for an erased member after `person.erased`: no row kept for them, no event of theirs, and no message of the console's that calls them by name.
A request of somebody else's that writes to an agent account erased meanwhile is answered `agent.not_found` (404), as one sent afterwards is.
What a plugin does of its own accord, in a job, a hook or as itself to another plugin, goes on whoever enabled it is out or erased, and is recorded under that administrator's id as before ([The board](../plugins/board.md)).
What a request of somebody else's had read of them before and writes after is looked for once more an hour later, by their id.

Erase nobody while a new version is being rolled out: a process of 0.8 beside one of 0.9 may write a line that says a login and no id, which nothing finds afterwards.

## What goes and what stays

What goes is everything that says who the member was.

- Of the row: `name`, `avatar`, `email`, `title`, `handle`, the provider's id of the account, the language, the manager, the settings of their notifications and their home, and when they last signed in.
  `login` becomes `removed member`, `role` becomes `member`, and the row says `erased: true`.
- What was theirs alone: sessions, tokens, requests to connect, notifications to them and about them, what they followed, their places in projects and teams, the accounts at a messenger said to be theirs, what they began connecting, their grants and notices of plugins, and the listings bound to them.
- A listing of the login they carried that nobody signed in with, where it was made before they were taken out.
  One an administrator made after that is that administrator's word: it stays, and so does the `person.listed` line that says it.
- An agent account's word of how it takes a writer ([ADR-0355](../../adr/messenger.md)), where the writer is an account at a messenger said to be theirs: the word goes with the id, who they are decides again, and that account's runner reads its words anew.
- Their id in the settings of an agent account whose supervisors named them for its costs ([`costs`](../runner/settings.md)): the others named stay, and where there is none, its supervisors decide alone.
- Of an agent account besides: its secrets with their offers and the record of who read them, its signals and wakes, the files that were sent to it, what its sessions reported of their turns, its settings, what it listens to, its machines, its invitation, and its sessions with their transcript, turns and files.
  The environments its command is signed in at go too, and where it runs at the console, the sign-ins to its product, a linking of one under way, and what the console's runner keeps for it.
  The bytes of a file sent to it leave the store, unless something else of the workspace names the same bytes: a comment, a page, a plugin, another account it was sent to.
  Bytes that somebody handed in again within the last hour wait for that hour, since what names them may still be on its way, and `stands` is `going` meanwhile.
- Of a person besides: every sign-in to a product they linked for an agent account, a linking they began, and every environment they signed an account in at ([At the console](../runner/at-the-console.md), [A desk away](../runner/a-desk-away.md)).
  The account goes on without it: its page then shows none and not why, and what comes for it waits in order until somebody links another or signs it in again.
- The name of the agent they acted through, kept beside what they did: `agent` of a task, a comment, a run, a goal, a page, its versions and its files, a note on skills, a signal, a decision's answer and its outcome, a record of a plugin, what they set up or offered an agent account and an event of the feed becomes `an agent`.
- Where they connected the Workspace's directory, the grant is dropped and the board told `workspace.directory_changed`; the grant is not revoked at Google.
- Where they kept the organization's skills, nobody does.

What stays is what they wrote and did: tasks, comments, reports, runs, decisions and answers, pages and their versions, files, goals and notes on skills, each under the same `id`, which is the anchor.
A member who reported to them still names the anchor as their manager, as with a manager who is out.

- A text that names them stays as written: a comment's words, a task's, a page's, a message a member sent to an agent account, and the `excerpt` in which an event quotes the beginning of any of those.
  The console removes no comment and searches no member's text for a name; the mention kept beside a comment, by id, is taken away, so that the name in the text is a word and no link.
- What the workspace says of itself stays as an administrator wrote it, or whoever runs the console: `linesLeft` says which of its lines held the same name, and its own name is not read for one.
- The name of a machine and of its user on it stays with every other agent account that runs or ran there, on its runner's row and its sessions: a person's own machine may be called by their name, and nothing links a machine to a person.
  It goes with that account, or, of its runner, once the account runs elsewhere.
- A file a person sent with a message to an agent account stays with that account's record, as the message does, and goes when the account is erased.
- What they wrote to an agent account at a messenger stays in that account's record as its wake carried it, under the id the messenger gives them.
  Once they are erased that id is nobody's here, so what names it is removed as an outsider's is, by `POST /api/v1/outsiders/erase` (below), which refuses the account of a member.
- What a plugin keeps of them is the plugin's to remove (below); one that is off removes nothing until it is enabled again, or purged.
  An event a plugin told the others of says what that plugin put in it, and goes with its age, after ninety days.
- What no removal reaches ([below](#what-no-removal-reaches)): the transcripts of other agent accounts, the months moved out of the database, the backups and copies, the log, and what lies outside the console.
- An erased agent account's handle stays taken ([ADR-0353](../../adr/workspace.md)): `POST /api/v1/agents` with it answers `agent.handle_taken`.
  A person's login is free: the same account signing in again is a new member with a new `id`, let in by whatever lets anyone in, a domain, an organization or a new listing, and nothing says they were taken out before.

### What the console itself wrote of them

The feed's lines and the messages the console sent to other accounts are the console's words, and name nobody afterwards where the console keeps them, on the feed and on those accounts' record.
What such an account's agent was handed of a message stands in its transcript too, and stays there ([below](#what-no-removal-reaches)).

- An event says whom it is about by id, beside the login it shows: `personId` with `login` (`memberId` for a member of a project), `managerId` with `manager`, and `deciderIds` in the order of `deciders`.
  A line that says the erased member's id is rewritten: `login`, `manager` or their place in `deciders` says `removed member`, and a `handle` or a messenger's `account` beside it is taken out.
- A line with no id, one written before the console kept them or one about a login nobody had signed in with, is read by the login, whatever its case, and rewritten the same way where no other member of the workspace carries that login.
  A line with no id written under a login they had before the provider renamed them is not found.
- What a plugin's command was asked with, the `args` of a `plugin.command` event, is somebody's words, and is read through for what they went by: their login, their handle, their work address and the name they were shown by, each with or without `@`, in every text of it, however deep, and in what an object within it is keyed by.
  Each becomes `removed member`, where it is the whole of the text or a whole word of it: with nothing of a longer word, login or address beside it (`carol-2`, `carol.dev` and `carol@elsewhere.example` are not `carol`).
  A particle put to it stays (`carol에게`). A login, a handle and an address are found in any case, and the name as they wrote it, since a name is made of words (`Will` and "will").
  Left, with `namesLeft`, is a name another member goes by too, and one that ends or begins in a script that writes no word apart where another letter stands beside it (`민지` in `민지원`).
  Left without a word is what stands inside the longer name of somebody else (`minji` in `Kim Minji`), a login they had before the provider renamed them, and whatever says who they are by none of these.
- `agent` of an event they did becomes `an agent`, and so does the agent a run's line names in its data where the run was theirs, whoever ended it or took it over.
  A run they took over from another member still names that member's agent.
- `summary` of a run that is taken over says `Taken over.` and by whom the feed's line says, by id; one written before 0.9, which said the name of the agent that took it, is rewritten where that agent was theirs.
- A signal the console wrote to another account (`source` `board` or `console`) is kept with the ids of the members its own words name, and what each is called there; no route answers either.
  By that id it is found, whoever else is called so, before or since, and whatever the member was called later: the name becomes `removed member` in the console's lines, as a whole word, and the id goes from beside it.
  A signal about the account itself, under the key `agent:<handle>` or `sign-in:<handle>`, says `removed member` in its key and wherever those lines say the handle.
  What such a signal carries of somebody's own words, a comment or the note of an offer, each line behind `>`, stays as written, as the comment does.
  A signal a member wrote, their own words or a messenger's, stays as written too.
- A signal of before 0.9 has no ids beside it, and is read for `@<login>` and `@<handle>`, as whole words, where it was written before they were erased: a longer login that begins the same is left.
  A login they had before the provider renamed them is not found in one.

A name another member carries too is never read as the erased member's.
Two members may have one login, at two providers or one after the other, and an agent account's handle may be somebody's login.
Where that is so, only what says whose it is goes: a line with their id, a message kept with it, and one whose key names their account.
A line with no id, what a plugin's command was asked with, and `@<name>` in a message of before 0.9 are left as written, and the answer says `namesLeft: true`.

The feed's numbers, kinds and times stay as they were.
The erasure writes `person.erased` with `personId`, the anchor's id, and nothing else of the member; the actor is who erased.

## What the reads answer afterwards

An erased member is in no list of `GET /api/v1/people` and found by no `?login=`, no handle and no search.
Wherever something they wrote names its author, owner, worker, reviewer or decider, the person is answered with `erased: true`, `login: "removed member"` and no name: a page shows its reader's words for a removed member there, and the command the login as it is.
Where what they did names the agent it came through, `agent` is `an agent`: a page shows its reader's words for that too, and the command the token as it is.
Their work (`GET /api/v1/people/<id>/work`) and an agent account's page and routes answer as for an id or a handle nobody has.
A plugin that holds `events:console` is told `console:person.erased`, one that was off then as it is enabled again ([Events, hooks and jobs](../plugins/events-hooks-and-jobs.md)).

## `POST /api/v1/outsiders/erase`

Removes what the console keeps of someone outside the workspace who wrote to its agent accounts at a messenger ([ADR-0357](../../adr/workspace.md)), and answers `{ "words", "counts", "signals", "events", "monthsAway", "textsLeft", "more", "cursor"? }`: counts, what it did not reach by month, and never the account.
Such a person has no account here and no row to be erased as; what there is of them is found by the id their messenger gives their account, as a wake names who wrote.
It reads `{ "source", "writer", "cursor"? }`: the wake source they wrote through, by its name in the account's settings, and that id.
The id is in the body and in no path, and the console logs counts alone.

**It goes in parts.**
No index serves the search for an id in a text, so every wake and every event of a transcript is read once, a page of a thousand a statement, and a call goes on for about five seconds.
It answers what it removed itself, `more` where something is left to read, and with it the `cursor` that the next call is sent with the same `source` and `writer`; `more` is false once it went through everything.
Two removals of one writer side by side count each wake and each event once between them.
The first calls look at whatever would refuse it, and touch nothing; then the accounts' words and the runners' rows go, in one short change that searches for nothing, and after them the wakes and the events.
A removal that was broken off is asked for again without a `cursor`: what went is gone, and the rest is found.
That nothing is left is said by a whole pass whose counts are all zero and that passed over no text, and by nothing less.

**A long text that cannot be read is passed over, and counted.**
The store refuses that one object, as one in an archive class or under a key that is off, it holds other bytes under the hash, or nobody has the bytes any more: the event stays as it was, and the call goes on.
An event that names the writer, whose text or one of whose pictures the store does not let go, stands unsealed too, though what the store did let go of it is gone.
`textsLeft` is `[{ "month", "texts" }, ...]`, how many of each month the call passed over: whoever sends the calls adds them up, as the command does, which never says then that everything was read.
What to do is the operator's: bring that month's objects back, and send the same removal again from the beginning ([deploy/README.md](../../../deploy/README.md)).
A store that is away or answers an error of its own ends the call (`file.store_unavailable`, 503), and the same call sent again goes on from there.

**The id is held to what a writer's is at that source**, since it is searched for in every text (`request.invalid` otherwise, which says what one is and that a wake says who wrote):
at Slack a member's id or an app's (`U0123ABCD`, `B0123ABCD`), at Discord seventeen to nineteen digits, at any source eight characters or more and no date, and at a source of neither's with a digit among them.
At Discord a channel's id is spelled as an account's is: one that a wake of that source names as a conversation or a thread is refused (`outsider.is_place`, 409), with nothing touched.
A wake names one in its key, or, where its key names none, as of what was gathered, in a line of the console's own: the command that reads there (`Read there: console agent messages discord:<channel>`, with the flags it needs), or the list of what was written in and not read.
Nobody who writes at the messenger writes such a line: each of the console's begins with `#`, and each of somebody's words with `>`.
An account's word of where it listens refuses nothing: anything of that spelling may be said there, a writer's id among it.
A desk's own wake source that gives a person's id as the place, as a number a text message came from, has its writers refused the same way: name the conversation apart from the person in its keys.

For an administrator, signed in or through their agent's token, a person or an agent account alike.
An account the console knows a member by is refused (`outsider.is_member`, 409): a member is erased as a member.
An agent account that administers is refused where a wake or an event to remove is of its own record (`auth.forbidden`): what was written to it stays for whoever supervises it, and another administrator removes it.
No part of it takes from the asker's own wakes and events, whatever `cursor` is sent.

What goes, of every agent account of the workspace:

- `words`: the account's word of the writer ([An agent account's runner and its signals](agent-runner.md)), and each place it said it listens at, or leaves out, by the writer's id.
- `counts`: their id among who wrote most in the day's counts the account's runner last said of that source.
  Each runner's row keeps a digest that stands for them for two days, and what a runner says meanwhile is kept without them.
- What the accounts' runners hold of them on their machines, by that digest: each reads its account's words again with its next heartbeat, and lets go of the writer within two minutes ([What people outside the console write](../runner/messenger-outsiders.md)).
  One that is off does so once it runs again, within the two days.
  What the console keeps for a runner it runs itself goes with this call, whether that one runs or rests ([At the console](../runner/at-the-console.md)).
- `signals`: what each wake of that source that names them carried.
  The wake stays on the account's record under its number, with one line of the console's in place of its text; whatever else it carried goes with it, another writer's words handed over beside theirs, or a member's message it was read with.
- `events`: each event of a transcript that names them, in its text, its facts or the name of a file, sealed as an administrator seals one, by whoever asked, with a reason that names nobody:
  the wake as the agent was handed it, and what the agent read, said and did that names them, with its pictures.
  A text too long for the database is kept there by its beginning, and read through from the store.
  Every month whose tables are in the database is read, one the console put away ([ADR-0230](../../adr/transcript-and-usage.md)) as one it still answers from: such a month is detached, by the worker or by hand, and its tables stay where they were.

What stays:

- What a member wrote, where it names the account too: what a member told the agent account, a wake of the board's or of the account's own, a task, a comment, a page.
- A wake of another wake source, and whatever names an account whose id only begins or ends as theirs does: an id is found whole, with no letter or digit beside it.
  An escape before it is no letter of a longer id: JSON's (`\n`, `\u003c`), an address's or a form's (`%2F`, `%40`), a terminal's colour (`[1m`).
  At a source whose ids may hold `.`, `_` and `-`, a letter or a digit past a run of them makes a longer id too; Slack's and Discord's hold none, so a file named after the writer is found there.
- A wake a runner was raising as it was told, where its account's part was read by then: asked again some minutes later, the removal finds it.
  One that waits in a runner for its agent's next turn already is read by the agent as it was raised, and its events are found the same way.
- What an agent said that does not name them, an answer in its own words say.
- What no removal reaches ([below](#what-no-removal-reaches)): the months moved out of the database, the backups and copies, the log, and what lies outside the console.

Nothing is written to the feed, which would keep the id again; what they write afterwards is taken as anyone's is.

## What no removal reaches

One list for both, a member who is erased and someone outside whose words are removed.
The page of what the console keeps, `/kept`, says it in both of its lists, and [deploy/upgrading.md](../../../deploy/upgrading.md#whoever-was-erased-since) and [deploy/moving.md](../../../deploy/moving.md#what-a-copy-does-not-hold) say what whoever runs the console does about it.

- **The transcripts of other agent accounts.**
  Nobody else's session is written for a member who is erased, since each holds to the chain of its events: what another account was told of them stays there as it was handed over, by the member, by somebody else and by the console itself (`The agent account @<handle>, which reports to you, failed`), and so does what its agent read, did and said of them.
  Of someone outside, what holds their id is sealed in every account's transcript, and what does not hold it stays.
- **The months of a transcript that were moved out of the database**, by whoever keeps them.
  The answer names each of them (`monthsAway`) in which an erased agent account had a session, or, of someone outside, any agent account of the workspace: what it holds is removed where it is kept.
- **The backups and the copies**, of the database, of a workspace or a console that was moved, and of the bucket.
  Each holds what there was when it was taken. On a board that comes from one a member is in again, and is taken out and erased again, by the id; what was removed of someone outside is there again, and no board says of whom.
- **The console's log.**
  Nothing in it is rewritten, and how long it is kept is for whoever runs the console.
  It names a member by id, but for two lines: a sign-in that was refused stands there with the login the provider gave, and a request about an agent account with the account's handle in its path.
  Of a removal of someone outside it holds the counts and who removed it, and never of whom.
- **What lies outside the console**: on an agent's machine the product's own record of a conversation and a file the agent saved, and what the messenger, the model's provider, the git host and whoever else was written to hold.
