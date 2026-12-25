# Tasks, goals and notifications

A page of [the command line's specification](../cli.md), which says what holds for every command.

## Commands for work, tasks and goals

| Command | Asks the console | Says |
|---|---|---|
| `work [--person <member>]` | `GET /api/v1/work`, `GET /api/v1/people/<id>/work` | what is on the person's plate across their projects |
| `notifications [--unread] [--limit <n>] [--offset <n>]` | `GET /api/v1/notifications?unread=&limit=&offset=` | what the board told the member ([ADR-0157](../../adr/decisions-and-notifications.md)), a person or an agent account alike, the newest first, across the projects they may see |
| `notifications --read <id> [<id>...]`, `notifications --read-all` | `POST /api/v1/notifications/read` with `ids`, each once, or `all: true` | how many were marked read, and how many are still unread (`Marked 2 read; 3 still unread.`). `--read` without an id, the two together, a word without `--read`, and either beside `--unread`, `--limit` or `--offset` are not understood (`2`), and nothing is asked of the console |
| `notify` | `GET /api/v1/notifications/settings` | what the member is told of ([ADR-0157](../../adr/decisions-and-notifications.md)): a line per kind of `NOTIFICATION_KINDS`, `on` or `off`, with what it is of in a few words, and `(default: on\|off)` where they chose otherwise than a member who chose nothing has; a kind a newer console answers after them, by its name alone |
| `notify [--on <kind>]... [--off <kind>]... [--project-off <key>]... [--project-on <key>]... [--own-agents on\|off]`, `notify --reset` | `PUT /api/v1/notifications/settings`, once | the settings as they are now, as `notify` prints them |
| `task follow <number\|id>`, `task mute <number\|id>` | `GET .../tasks/<ref>`, then `PUT .../tasks/<id>/follow` with `on`: `true` for `follow`, `false` for `mute` | one line that says whether the task's notifications are on or off for the member now ([ADR-0157](../../adr/decisions-and-notifications.md)), and how, with the command that turns them the other way |
| `tasks [--state <state>] [--open] [--mine] [--category <key>] [--goal <id>] [--due <day\|today\|week\|overdue>] [--unassigned] [--search "<words>"] [--archived] [--limit <n>] [--offset <n>]` | `GET .../tasks?brief=true` with the filters and the page, the tasks without their bodies, which no line shows, and whole on `--json` | one line per task: number, state, priority, title, owner, workers, category, due day, what waits on it, and whether it is put away |
| `task <number\|id>` | `GET .../tasks/<ref>`, the decisions about it, the runs on it without their reports (`GET .../runs?task=&brief=true`; whole on `--json`), `GET .../tasks/<id>/comments`, `GET .../tasks/<id>/follow` | the task in full, after its id the address of its page on a line of its own (`page: <origin>/projects/<key>/tasks/<number>`), with its plan and its moments, and the discussion on it: each comment whole, with its files and the command that reads each |
| `task <number\|id> --brief` | `GET .../tasks/<ref>`, `GET .../decisions?open=true&task=`, `GET .../runs?task=&limit=1&brief=true`, `GET .../tasks/<id>/comments` | the task in brief ([ADR-0218](../../adr/cli.md)), for a reader whose question is where it stands |
| `task new <title> [--body <markdown>\|--file <path>] [--state <state>] [--priority <priority>] [--category <key>] [--goal <id>] [--starts <day>] [--due <day>] [--worker <member\|me\|none>]... [--reviewer <member\|me\|none>] [--parent <number\|id>] [--take [--rules <mark>] [--agent <name>]]` | `POST .../tasks`; with `--take`, then what `take` asks, from `POST .../runs` on | the number first (`Task #7 written: <title>`), the id, then where the task stands as the console wrote it |
| `task edit <number\|id> [--title <title>] [--body ...] [the same flags; `none` clears a field]` | `GET .../tasks/<ref>`, then `PATCH .../tasks/<id>` | one line that names the fields sent, by the words of their flags (`Changed on #7: priority, due.`), then the task's head as it is now, as `task` begins: number and title, state, priority, owner, workers and its reviewer where it names one, id and what it is part of, the address of its page, and its plan |
| `task pass <number\|id> ["<markdown>"\|--file <path>]`, `task back <number\|id> "<markdown>"\|--file <path>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/verdict` with `verdict`, and `words` where there are any | the verdict on a task that is up for review, in one act ([ADR-0215](../../adr/runs-and-reviews.md)): the words written as a comment of the member's and the task moved, to `done` for `pass` and back to `ready` for `back`, both or neither |
| `task archive <number\|id>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/archive` | the task's line, put away ([ADR-0029](../../adr/board.md)), whatever its state ([ADR-0030](../../adr/board.md)): out of the listings, the board and the calendar, open by its number still |
| `task archive --goal <id>` | `POST .../tasks/archive` | how many done or dropped tasks of the goal were put away; for an owner |
| `task restore <number\|id>` | `GET .../tasks/<ref>`, then `POST .../tasks/<id>/restore` | the task's line, back on the board |
| `goals [--category <key>] [--state <state>] [--search "<words>"] [--limit <n>] [--offset <n>]` | `GET .../goals?category=&state=&q=&limit=&offset=` | one line per goal of the roadmap: id, state, title, category, the days it starts and is meant to be reached by, how far it is ([ADR-0026](../../adr/board.md)); `--search` keeps those whose title has the words, every bare word typed being of them; a page at a time |
| `goal <id>` | `GET .../goals/<id>`, `GET .../tasks?goal=&brief=true` (whole on `--json`) | the goal in full, with its plan and the tasks that work towards it |
| `goal new <title> [--body <markdown>\|--file <path>] [--state <state>] [--category <key>] [--starts <day>] [--due <day>]` | `POST .../goals` | the title and the id; for an owner of the project |
| `goal edit <id> [--title <title>] [--body ...] [--state <state>] [--category <key\|none>] [--starts <day\|none>] [--due <day\|none>]` | `PATCH .../goals/<id>` | one line that names the fields sent, by the words of their flags (`Changed on goal <id>: state, due.`), then the goal's head as it is now, as `goal <id>` begins: id and title, state, category, days, who set it and its progress; never the body, which `goal <id>` prints ([ADR-0218](../../adr/cli.md)). `--json` is the goal whole |

Some commands need more than their row:

- `work [--person <member>]`: the open tasks they work on, the sooner due first, each with its project;
  where there are any, the tasks that are up for their verdict, in review and theirs to judge as the reviewer or else the owner, the longest in review first, under a line that names `console task pass` and `console task back` ([ADR-0215](../../adr/runs-and-reviews.md)), and that says,
  where one of them carries a decision that waits, that such a one is judged after its answer ([ADR-0255](../../adr/runs-and-reviews.md)), and no line of them where there is none;
  and the decisions waiting for their answer, each with who asked it, whom it is for and when it was asked, which is since when it waits ([ADR-0042](../../adr/decisions-and-notifications.md)).
  `--person` shows another person's plate, for an administrator or an owner of a project they are in: the open tasks they work on within the projects the asker may see, then, where there are any, the tasks that are up for that person's verdict ([ADR-0253](../../adr/runs-and-reviews.md)), without the decisions.
  The tasks done or dropped lately, which the answer carries as `closed` for the week on the plate's page, are in `--json` only.
  Needs no project.
- `notifications [--unread] [--limit <n>] [--offset <n>]`: one line each:
  its id, `unread` or `read`, when, why they are told, which is the kind with `(followed)` where they are told because they turned the task's notifications on themselves, the project's key where it happened in one, and what happened, who did it and through which agent, then the feed's own sentence for the event in English (`describeEvent`, the one the pages show), which names a task by its number,
  kept one line whatever it carries, and after it a decision's id (`(decision <id>)`), which `decision` and `answer` take; then a line that says how many are unread, with what marks them read, or `None unread.`; `--unread` keeps those not read;
  a page at a time, 50 unless `--limit` says otherwise (up to `MAX_NOTIFICATIONS_PAGE`), from `--offset` on, and a last line, `... more: --offset <n>`, where there is more; with nothing to list, `No notifications.` or `No unread notifications.` alone, `that far back` where an offset was given.
  Reading the listing marks nothing.
  Needs no project.
- `notify`: then the projects turned off, by key and name, and whether what an agent of their own did as them is told to them.
  They are of everything the member is told: what a plugin that carries notifications elsewhere, to a messenger say, sends of it is that plugin's own setting, and the command names no plugin.
  Needs no project.
- `notify [--on <kind>]... [--off <kind>]... [--project-off <key>]... [--project-on <key>]... [--own-agents on|off]`, `notify --reset`: the `PUT` carries the kinds named, the others staying as they are, as `kinds`;
  `ownAgents`; and, where a project is named, `projectsOff` whole, which is those that were, read first with `GET` of the same, less the ones turned on again, and the ones turned off now; or `reset: true`, alone.
  A kind that is none of `NOTIFICATION_KINDS` is refused with the kinds there are before anything is asked of the console (`2`), as are a kind or a project said both on and off, a word for `--own-agents` that is neither, and `--reset` beside another flag;
  a key turned off of a project the console has not, or does not show the member (`project.not_found`), is the console's to refuse, with nothing changed; a key turned on that was not off changes nothing.
- `task follow <number|id>`, `task mute <number|id>`: turned on where their settings would tell them nothing of it, `Notifications of #7 <title> are on: you are told of everything that happens on it. Turn them off: console task mute 7`; turned off where their settings would tell them, `... are off: you are told of it only where a comment names you. Turn them on: console task follow 7`;
  and turned to what their settings say already, `... are on, as your settings have it: you are told of it by the kinds you have on (console notify). Turn them off: console task mute 7` or `... are off, as your settings have it. Turn them on: console task follow 7`, so that a task muted and followed again tells them by their kinds as before.
  Their own choice of that one task; `--json` is the console's answer, `{ "on", "usual", "all" }`.
- `tasks [--state <state>] [--open] [--mine] [--category <key>] [--goal <id>] [--due <day|today|week|overdue>] [--unassigned] [--search "<words>"] [--archived] [--limit <n>] [--offset <n>]`:
  the tasks put away are left out unless `--archived` asks for them alone; a page at a time; a search that finds nothing says so with the words it looked for, and, where they were several, that every one must be in a title and fewer find more;
  `--mine` and `--unassigned` not together;
  `--search` is `q=`, the words of a title or a number, every bare word typed being of them ([ADR-0179](../../adr/pack.md)),
  how a task is found as a parent, [ADR-0037](../../adr/board.md).
- `task <number|id>`: the address of its page is made from the console's origin and the pages' route and asked of no console, so that an agent that tells a person of the task links the task and not the console's front page.
  A line says whether the task's notifications are on for the member ([ADR-0157](../../adr/decisions-and-notifications.md)), and how:
  `notifications: on, as your settings have it`, `notifications: on, turned on by you: you are told of everything that happens on it`, `notifications: off, turned off by you: you are told of it only where a comment names you` or `notifications: off, as your settings have it`; `--json` carries it as `follow`, `{ "on", "usual", "all" }`.
- `task <number|id> --brief`: its head, as `task` begins, without the line of who it was written through and that of its notifications; `decisions waiting: <n>` with the first three, a line each, the id, the question cut to a line, who asked and when, and `... <n> more` where there are more, or `decisions waiting: none`;
  `latest run: ` and the run's line as `runs` prints it, with `ended: <moment>  summary: <the summary, cut to a line>` under it where it is over, or `runs: none`; `comments: <n>, the last by <member> at <moment>`, or `comments: none`; and a last line with the command that reads the task whole, `--project`, `--url` and `--account` as they were given.
  Never the body, a comment's words or a report.
  The workers, and whom each decision is for, are named three at the most and the rest counted (`and <n> more`).
  Within `TASK_BRIEF_AT_MOST` characters whatever the task carries, which a test holds: what is past it still, names as long as a login may be, is cut and counted (`... cut here: <n> characters more, in the task read whole`), and the last line is kept.
  `--json` is what `task <number|id> --json` answers, whole, with the flag as without it.
- `task new <title> [--body <markdown>|--file <path>] [--state <state>] [--priority <priority>] [--category <key>] [--goal <id>] [--starts <day>] [--due <day>] [--worker <member|me|none>]... [--reviewer <member|me|none>] [--parent <number|id>] [--take [--rules <mark>] [--agent <name>]]`:
  where the task stands is its state, which is what a caller that said none did not have, its priority, owner and workers, what it is part of, the address of its page, as `task` prints it, and its plan;
  never the body, which the caller has just typed ([ADR-0218](../../adr/cli.md)); `--json` is the task whole, as the console answered it; `--worker` given again, or with commas between, names several, in place of the workers there were, and `none` alone nobody.
  `--reviewer` names the member who judges the task once it is up for review, and is told then ([ADR-0215](../../adr/runs-and-reviews.md)); `none` leaves it with its owner, who judges where nobody is named.
  Where one is named, the line of the task's state ends with `reviewer: <member>`, here and wherever a task's head is printed.
  With `--take` the task is written and taken in one command, in that order:
  the number and the id first, then what `take` prints, `--rules` and `--agent` as `take` has them, the task's lines once, there, with one line in place of the body this command has just written (`body: as this command wrote it, left out here; console task <number> prints it`), and on `--json` what `take` answers with the task as it was written beside it (`written`).
  The task is written `ready` where no state is said, since an idea is not taken; a state that cannot be taken (`done`, `dropped`) is refused before anything is written, as are `--rules` and `--agent` without `--take`.
  Where the take fails after the task was written, the task's two lines are on the output (on `--json`, `{ "written": ... }` alone), and the error says, before the console's own words for the refusal, that the task is written and was not taken, and that `console take <number>` is the way on: the task is not written a second time.
  Where the run began and only a read after it failed, the error says that the task is written and taken, by which run, and that it is neither written nor taken again (on `--json`, `{ "written": ..., "run": ... }`), since the command run again would write the task a second time.
  The exit code is the refusal's.
- `task edit <number|id> [--title <title>] [--body ...] [the same flags; `none` clears a field]`: never the body, the comments or the runs, which `task <number>` prints ([ADR-0218](../../adr/cli.md)).
  `--json` is the task whole, as the console answered it.
- `task pass <number|id> ["<markdown>"|--file <path>]`, `task back <number|id> "<markdown>"|--file <path>`: One line, `Passed #7 <title>: it is done now.` or `Sent back #7 <title>: it is ready now, and your words are a comment on it.`, and never the words, which the caller typed;
  a second line where a decision about the task still waits, `1 decision about it still waits for an answer: console task 7 --brief`, since a verdict is held to no answer ([ADR-0255](../../adr/runs-and-reviews.md));
  whom the words name, and which word after an `@` names nobody, on lines of their own as `comment` says them ([Runs and decisions](runs-and-decisions.md));
  `--json` is the console's answer, `{ "task", "comment" }`.
  The words are an argument, `--file`, or `-` on standard input: `pass` takes them or goes without, and `back` without them is not understood (`2`), with nothing asked of the console.
  Whoever may change the task's state may give it; who is asked for it is the task's reviewer, or its owner.
  A task that is not up for review is the console's to refuse (`task.not_in_review`), with a line that names `task edit --state`.
