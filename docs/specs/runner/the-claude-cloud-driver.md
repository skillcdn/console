# The `claude-cloud` driver

A page of [the runner's specification](../runner.md); what every driver is to the runner is in [The driver](the-driver.md), and what the runner leaves undone under a driver whose product works elsewhere in [A desk away](a-desk-away.md).

Claude Code at work on its provider's machines, in a session a person made at the product's page, spoken to by the product's own binary, unmodified, on the runner's machine: `claude -p --cloud <session>` ([ADR-0383](../../adr/agent-sessions.md)).
A session of the runner's starts no process.
A message is one call of that command, which hands its words to the session there and ends as soon as they were taken: the call reads no turn, and nothing it prints says what the agent then does.
The desk's repository is checked out where the agent works, by the environment the session was made in: the runner's machine holds `runner.json` and the binary's sign-in, and nothing the agent works on.

The driver ships **outside what a version of 0.9 promises to keep**.
It was written from one build of the binary (2.1.358) and from what that build answered when it was run signed in, on Windows (2026-12-28): its name, its keys in the account's settings, its lines on the record and what it reads may change in a patch release, with the product.
**No message was taken by a real session in that run**: a session is made by a person at the product's page and by no script, so the answer of a message taken is the tests' own.
What was seen and what was not is [at the end of this page](#what-was-seen-run-and-what-was-not).

## A call a message

- **The words** of a call, in this order: `claude -p --cloud <session> --output-format json`.
  The message goes in on the standard input, which is then closed, and is never an argument.
  Several messages that waited behind a call are the next call, a blank line between them.
- **Where it runs**: in an empty folder of the driver's own, made for the OS account alone under the system's folder for what does not last and taken away with the session, and never in the desk, of which the command then reads nothing.
  The call is handed no variable beside the runner's own: no secret of the account's store is its to read ([A desk away](a-desk-away.md)), and the product finds its sign-in in the OS account's home.
- **The session** is `cloud.session` of the account's settings ([An agent account's settings](settings.md)): the id the product tags a session with (`cse_…` or `session_…`), or the address of the session at the product's page, of which the driver hands the command the id alone.
  The driver makes none: the product begins a session from a terminal a person sits at, and from no call.
  With none named, or a name the product does not tag as a session, the driver starts nothing and says what is needed (`no_session`, `unset`), `failed` with `start`.
- **The conversation** is that session, for every session of the runner's: the driver says its id as the conversation, and what the runner keeps beside it changes nothing.
  A new conversation, another model and another effort are chosen at the product's page and not from here: where the runner asks for one, the record says once a session that the product's session stands (`session_kept`).
- **A reset begins no new conversation** (`can.anew: false`).
  A supervisor's reset and the account's own end the runner's session and let go of what waited, as under every driver, and the next session goes on in the same session there.
  The agent's first message then says that it was reset and that this is the conversation it was in, never that the conversation is new, and the record says the same to whoever reset it (`session_kept`).
  `conversation: daily` and `weekly` in the settings begin nothing either: the day's briefing is handed to the session as any wake.
  A new conversation is a session a person makes at the product's page, its address said in the settings.
- **What runs unasked** there is the session's own, chosen where it was made: `permissions` in `runner.json` is not read, and neither is `browser`.
- **A picture** is not handed over: the command takes words.
  The message names it, as it names any file, with the command that writes it where the agent works.

## Whether a message was sent

The command answers with one line of JSON on its standard output, `{"ok": …, "session_id": …}` with an `error` where it refused, and ends.
The driver reads the first line that is such an answer, of 64 KiB at the most, and nothing after it ([ADR-0384](../../adr/agent-sessions.md)):

| The call ended | The message | The driver |
|---|---|---|
| with `"ok": true` | was taken by the session | says `taken`, once for each message of the call |
| with `"ok": false` and words the driver knows | was not sent | goes by the words ([below](#a-message-that-was-not-sent)) |
| with `"ok": false` and other words | may have been sent | says `outcome_unknown` for each message, with the product's words |
| with no answer and a refusal on its standard error that the driver knows | was not sent: the command refused its own words before it called anybody | `The product refused the turn.` with its words, `failed` with `start` |
| with no answer otherwise, ended by the driver two minutes after its process began, by an interrupt, or stopped before it answered | may have been sent | says `outcome_unknown` for each message, with why it was ended and what it wrote |

The second and fourth rows were seen with the real product.
The first is the tests' own, and so are the words of the third and the fifth: no call was lost on the way in the run.
Nothing but the product's own `"ok": true` of this call says that a message was taken: no other line it prints does, and a call that had said so before it was ended is taken.

A call that does not end is ended: asked first (`SIGTERM`), made to two seconds after (`SIGKILL`), and waited for two seconds more and no longer, since a program that stands before the binary cannot pass the second on and may keep the call's pipes open.
An interrupt, and a message to be read now, end a call that runs and has not answered the same way, so that one that hangs holds nothing back: its message is then of the last row, and the next call takes what waited.
A call that waits at the console for its process to begin is not ended by either: it keeps its place, and what came meanwhile is the next call's.

## A message that was not sent

- **The session is not there**: `Session not found: <id>`, or an id the product does not read as one (`invalid session ID: must be a cse_… or session_… tagged ID`), exit code 1.
  Said with the product's words (`no_session`), `failed` with `start`: the runner keeps the message and tries again after its cool-down, and the setting is the account's to mend, or a supervisor's.
- **Nobody is signed in to the product**: `Cloud sessions need a claude.ai sign-in. Run claude auth login …`, exit code 1, is `failed` with `sign_in`, said with the product's words.
  The product asks for the sign-in before it reads the session's id.
  A token in a variable is no sign-in for the provider's machines, which the product says in other words, read the same.
- **The usage limit**, read by the words every driver reads one by, is `failed` with `usage_limit`.
  Not seen.
- **The command is not there**, or no folder could be made for it: `failed` with `start`, said as every driver says it.

## A turn's end

The call ends when the session took the message, and the turn then runs where nobody here reads it.

- **A report of the session** says what it did and that its turn is over ([A desk away](a-desk-away.md#what-the-products-own-session-reports)).
  A hook of the product makes it there, as a turn ends: `console agent record`, run by the `Stop` hook of [the place](#the-place-a-person-makes), reads the product's own record of the conversation and sends the turn it ends with.
  The driver reads one by a schema (`agentReportSchema`), as untrusted data, and says its lines on the record: what the agent said and thought, its tool calls and their results, each cut to the record's bound, then the turn's end with the counts the report carries.
  A report that carries no count says none, never zero ([ADR-0391](../../adr/transcript-and-usage.md)).
  A report says which session it is of, and the driver reads those of the session the settings name, by its id under either tag, `cse_` as the product tells it to the session or `session_` as its page's address does.
  One of another session of the account's ends no turn here and leaves no word of its own: it is left out, and the record says so once (`report_elsewhere`).
  One that does not read as a report is said once as a line of an unknown kind and changes nothing; one heard a second time, by its key, is read once.
  An end is an end for the messages its turn read, which the report says (`read`, [A desk away](a-desk-away.md#what-the-products-own-session-reports)), and for no other: one that the session took meanwhile is the next turn's, and its end is waited for.
  One that names the message of a call that has not answered is said once that call has, whatever other end is reported in between.
  One that names a message whose call has not answered is said once the call did; a call that was lost is then no loss, since the session has the message.
  A report that names no message of the runner's, a person's own turn at the product's page or one of a second session in the desk say, ends nothing that names a signal.
  One that does not say what its turn read is an end for the messages whose calls have answered, and says how many they are (`messages`, [The driver](the-driver.md)).
  It is said at once while a turn is under way; else once the call under way answered, with its message counted where it was taken.
  A message whose call was never begun, as the session was stopped while the call's folder was made, was sent to nobody and is counted by none: it is the runner's still.
- **With no report**, the driver waits ten minutes for the first word of a turn, and two hours after a report that did not end it, and then lets the turn go: the record says that nothing told its end (`turn_unheard`), a turn is over by that line for whoever reads the record, and the runner writes no word that it completed, with no count.
  A report that arrives after that is read all the same.
- **Nothing here stops a turn.**
  The driver says `steer` false: a message sent during a turn is the next call's, whatever its priority, and an interrupt ends no turn.
  It says so once a turn on the record (`turn_goes_on`).
  Whether the session puts a message it takes during a turn into that turn is the product's own, and was not seen.
- **A session stopped in a call** ends the call as above; stopped in a turn, the turn goes on where the product works, and the record says that the rest of it is not seen.

## The model, the effort and what is not known

The driver offers no model and no effort, and says none it was not told: the session runs what it was made with.
A report says the model and the effort the session ran its turn with, and the build of the product there, and the heartbeat then carries them.
With no report the model, the effort, the turns' ends, the tools they called and their counts are not known, and are shown as not known: the turn says so then (`unknown`) and its counts are `null` ([ADR-0391](../../adr/transcript-and-usage.md)).

## Signing in, and setting a machine up

The binary signs itself in on the runner's machine by a person's `claude auth login`, and the runner holds no credential of the provider's.
The driver asks the command when that sign-in ends (`claude auth status --json`), as the `claude` driver does, with no variable.
`console agent setup --driver claude-cloud` looks for the `claude` command, and for no browser; a setup that is told no driver never chooses this one.
It says once, as a note, what it cannot see from the runner's machine and stops for none of it: that the account's settings are to name the session, and that the `console` command is needed where the agent works, with the account's own sign-in in the variables below.
Where no desk is there it writes the desk away ([the-desk.md](the-desk.md)), and says in a line what comes next: the desk is pushed to its git host, a supervisor makes the place below as the account's page leads, and the agent does the rest there itself.

## The place a person makes

A person makes an environment at the product's page and begins a session in it with the desk's repository, as the account's page leads ([Setting an account up](at-the-console.md#setting-an-account-up)).

- **Its name** is `desk-<handle>`, by which the console's link to a new session has it chosen.
- **A setup script** of one line, which installs the console's command and has it write what the desk lacks: `npm i -g @skillcdn/console --loglevel=error && console agent setup --cloud || true`.
  The last word is for the product, which begins no session where a script fails: the agent runs the line again, and says itself what it could not do.
- **Variables**, `CONSOLE_URL` and `CONSOLE_TOKEN`, which the command reads as a pair at every call ([cli/signing-in.md](../cli/signing-in.md)), and `NODE_USE_ENV_PROXY` with `NODE_NO_WARNINGS`: nothing signs in there, and no sign-in is written on a machine.
  `CONSOLE_TOKEN` is a sign-in of the account itself, kept with the environment and never in the desk.
  Whoever supervises the account makes it on the account's page, for this environment ([a-desk-away.md](a-desk-away.md#the-sign-in-an-environment-is-given)).
  A token the account made is not one: the console refuses it where a secret is read and where a turn is reported (`agent.own_command`, [REST](../rest/agent-runner.md)).
- **Network access** to every site ("Full"), or at the least to the console's domain ("Allowed domains") with the package managers allowed.
  An environment begins without the console's, and the one called Default stays so.
- **The session names itself**: the agent's first word there is the same line, by which `cloud.session` and `cloud.repository` are said in the account's settings.
  A session keeps the environment it began in.
- **The hook** is in two files: the desk's own `.claude/settings.json`, which the product reads where a session begins in the desk and nowhere else, and `~/.claude/settings.json` of the machine, into which the line merges it.
  The second is read wherever a session began, and by one at work already: written during a turn, it ran as that same turn ended.
  Where both run, a turn is reported twice by one name, and the console keeps it once.

Seen in a real environment on 2026-12-31, an account's of a console on the internet:

- The script ran and installed before the session began, without the environment's variables, which reach every command of the session and not the script.
- The link to a new session brought its first message and its environment, and its repository where it named one. Begun without one, the session stood in a folder with no checkout; it added the repository itself, by a tool of its product's, asked first, and ran the line again.
- The push to the default branch was let through, and `CLAUDE_CODE_REMOTE_SESSION_ID` names the session as the console has it named.
- Node.js 22.24.0 is the first in the path there, older than the package asks for, and 24.24.0 lies beside it. The command did all of this on the first.

The documentation has a network secret too, which the product's proxy puts into requests to a domain and no program there reads.
The token is not kept so: a new environment's form offers none, its fields differ by a person's role there, and whether it takes the place of a header the command sends is not said.

## What the command refuses

What the real command answered; the stand-in of the tests (`runner/testing/claude-cloud.ts`) refuses the same in the same words.
Where the answer is JSON, the same words follow `Error: failed to send message to cloud session <id>:` on the standard error.

| Asked | Its answer | Exit | Under the driver |
|---|---|---|---|
| A session the provider does not know | `{"ok":false,…,"error":"Session not found: <id>"}` | 1 | `no_session`, `failed` with `start` |
| An id that is tagged and is none | `{"ok":false,…,"error":"invalid session ID: must be a cse_… or session_… tagged ID"}` | 1 | `no_session`, `failed` with `start` |
| With nobody signed in | `{"ok":false,…,"error":"Cloud sessions need a claude.ai sign-in. …"}` | 1 | `failed`, `sign_in` |
| With a token of a variable in place of a sign-in | `Error: Cloud sessions aren't available: … didn't accept this session's credentials …`, on the standard error alone | 1 | `failed`, `sign_in` |
| A word that is no session's id or address | `Error: --cloud "<word>" is not a cloud session ID or URL.`, on the standard error alone | 1 | Never said: the driver hands over a tagged id alone |
| No words on the standard input | `Error: non-interactive --cloud <session_id> requires a prompt (positional or stdin).` | 1 | Never said: a message has words |
| `--output-format stream-json` | `Error: --cloud <session_id> does not support --output-format stream-json` | 1 | Never said |

## What was seen run, and what was not

- **Run by hand** with the real product, signed in (2.1.358, Windows, 2026-12-28), each call from an empty folder and each to a session that is not there: every row of the table above;
  the words read from the standard input, 75 KB of them among it; a session named by its address, of which the command reads the id; an empty home for the product, read as nobody signed in; and `claude auth status --json` signed in and not.
  No call left anything in its folder.
- **Held by tests** that call nobody (`claude-cloud.test.ts`, `runner-claude-cloud.test.ts`, `drivers.test.ts`), against the stand-in: each row of both tables, the runner's delivery over the driver as it ships, a report's lines and a turn let go, and what the command prints and what a report says read as hostile.
  The report's whole way is held against the console itself (`apps/console/src/agent-reports.int.test.ts`): lines shaped as the product writes them, the report `console agent record` makes of them, the route, the stream, the runner over this driver, and the lines on the session's record.
- **Run by hand** for the report: one headless turn of the real product in a scratch folder with a `Stop` hook (2.1.358, Windows, 2026-12-28), from which the shape of what a hook is handed and of the record's lines was read.
  `console agent record` itself was not run by a real hook.
- **Seen of a second session**, started by the agent in the desk (`claude -p`, on this machine with an invented name in the variable): the `Stop` hook runs in both, each under the first one's `CLAUDE_CODE_REMOTE_SESSION_ID`, and nothing else the hook is handed says which of the two is the account's.
  Its turn would be reported as the account's own, and its end taken for the end of the turn it was started in; no message is lost by it, since what an end counts was taken.
  So the desk's `AGENTS.md` has the agent start one without that variable ([The desk](the-desk.md)), and `console agent record` then sends nothing of it.
- **Seen under a console that runs the account itself**, on Linux (2026-12-31), with one session in an environment made as above: its words handed over and taken, answered `"ok": true`; a turn's report by the `Stop` hook, whose lines, counts and context were those of the product's own record;
  and a turn nobody told the end of, let go, after which the next message named what the session had been handed and asked it to go on with what was not done, and it did.
  That turn was not told because the session had begun beside its desk, whose hook it did not read; put into the machine's settings meanwhile, the hook ran as that turn ended.
  A session begun beside its desk later had the line put the hook there itself, commit nothing, and name the `AGENTS.md` to read; its turns were reported whole.
  Asked for a new conversation, the record said that the one there goes on, and it did.
- **The console sets no window for its context**, and none was found set there: the session says `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=92` by itself, and its `~/.claude/settings.json` holds the hook alone (2.1.358, 2026-12-31).
  So the product's own default stands, by which it compacts near 400,000 tokens on a model whose window is a million, and whoever chose the whole million at their product account has that in their cloud sessions too.
- **Not seen**: that same second session at the provider's; a message sent while a turn runs there, and whether the session puts it into that turn;
  a call that hangs, and one ended by an interrupt; a usage limit, whose words there are not known; a sign-in that ran out; a call lost to the network;
  the driver under a runner of a machine with a real session; the driver on a Mac; an agent account at work on a task under it for longer than a trial.
