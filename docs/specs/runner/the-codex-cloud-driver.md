# The `codex-cloud` driver

A page of [the runner's specification](../runner.md); what every driver is to the runner is in [The driver](the-driver.md), and what the runner leaves undone under a driver whose product works elsewhere in [A desk away](a-desk-away.md).

Codex at work on its provider's machines, spoken to by the product's own binary, unmodified, on the runner's machine: `codex exec --cloud` ([ADR-0382](../../adr/agent-sessions.md)).
A session starts no process.
A message is one call of that command, which begins a thread there or goes on with one, prints what the agent says as JSON, a line each, and ends with the turn.
The desk's repository is checked out where the agent works, by the environment the account keeps at the provider: the runner's machine holds `runner.json` and the binary's sign-in, and nothing the agent works on.
That environment is the account's to make ready: its settings name it, and the `console` command is installed in it and signed in as the account, since every message names commands of it and nothing on the runner's machine reaches there.

The driver ships **outside what a version of 0.9 promises to keep**.
It goes with 0.180.0 of the binary, which a console's own runner ran signed in (2026-12-31), and was written from what an alpha of the same did, 0.180.0-alpha.5.1, run by hand on Windows (2026-12-28): its name, its keys among the account's settings, its lines on the record and what it reads may change in a patch release, with the product.
What was seen and what was not is [at the end of this page](#what-was-seen-run-and-what-was-not).

## A call a turn

- **The words** of a call, in this order: `codex exec --cloud`; `--env <environment>` with a thread to begin, or `resume <thread>` with one to go on with; `-i <file>` for each picture; `--json --skip-git-repo-check`; `-m <model>` with a thread to begin; `--effort <level>`; and `-`, which stands for the message.
  The message goes in on the standard input, which is then closed, and is never an argument.
  Several messages that waited are one call, a blank line between them.
- **Where it runs**: in an empty folder of the driver's own, made for the OS account alone under the system's folder for what does not last and taken away with the session, and never in the desk, of which the command then reads nothing.
  No call that was run left anything in its folder, and the product's own configuration did not change.
  The call is handed no variable beside the runner's own: no secret of the account's store is its to read ([A desk away](a-desk-away.md)), and the product finds its sign-in in the OS account's home, as it does under the `codex` driver.
- **The account's settings** say where the product works, under `cloud` ([An agent account's settings](settings.md)): `environment`, the id the provider gives the environment a thread begins in, and `session`, a thread for the account's conversation to begin from.
  The runner goes on with the thread named while it keeps no conversation of its own, and goes to it once where it is named, or another than before, while it keeps one; once the product named that thread to it, the runner keeps it as any other.
  A reset, a supervisor's or the account's own, and a new day or week where `conversation` says so, begin a new thread in the same environment, as the message after one tells the agent: `session` says where a conversation begins, and not what it is for ever.
  Each is one word, and is handed to the command as one.
- **No thread begins in the product's own default machine.**
  A call that names no environment begins there, with no desk, no `console` and none of the account's variables, and its turn ends well: nothing of it says that the agent was somewhere else.
  So where the settings name no environment, or one that does not read as a word, the driver begins nothing and says what is needed (`no_session`, `environment`), `failed` with `start`; the runner keeps the message.
  Half of an environment's id (`asenvcfg_…`) and a running machine's own (`ccarenv_…`) are named so too, and never sent; an id of any other shape is, since the provider's older ones were not seen.
  The same holds where a conversation is to begin from a `session` that is no id of a thread's (`thread`).
  At the console an account whose settings name neither waits for a place (`place`) and is handed nothing.
- **The conversation** is the thread: its id is the first thing the command prints (`thread.started`), the runner keeps it, and the next session goes on with it.
  A thread keeps the environment and the model it began with, and the product refuses either beside `resume`, so the driver says neither there.
  So another `environment` named in the settings lets the thread kept go, once, and the next message begins one there, which the record says ([the settings](settings.md)).
- **A thread begins on a machine as its environment was published**, in the folder above the desk's (`/workspace`), whose `AGENTS.md` is then in no context.
  So the first message of one begins with the line that brings the desk up ([A desk away](a-desk-away.md#what-the-agent-reads-in-its-place)), and stays the first until a turn is known to have begun in the thread: the runner keeps that with the thread, for a session after this one that goes on with it.
- **A thread the provider keeps no more** is said in the transcript with the product's reason, and a new one begins with the same message, as under the `codex` driver:
  where the id is none of a thread's, or the step that opens the thread is answered with the provider's status for an argument it refuses, which is what it answered for a thread it did not know.
  Another failure of that step, a service that could not be reached say, leaves the conversation as it is, `failed` with `start`.
  A thread that the settings name is not replaced by the driver: they are the account's to mend, or a supervisor's, and a reset begins a new thread.
- **What runs unasked** there is the environment's own.
  The command takes no permission mode beside `--cloud` and refuses the ones of a run on this machine, so `permissions` in `runner.json` is not read, and neither is `browser`.

## Whether a message was sent

The call is all the driver reads, and it may end before the product says what became of the message.
What it had printed by then tells, in three ways ([ADR-0384](../../adr/agent-sessions.md)):

| The call ended | The message | The driver |
|---|---|---|
| after `turn.started` | was taken: a turn began with it | says `taken` as that line is printed, once for each message of the call |
| having printed no thread | was not sent: a turn is asked for on an open thread alone, and the product prints the thread before it asks | goes by the product's words: holds the message, begins a thread anew, or says why it cannot go on ([below](#a-message-that-was-not-sent)) |
| with the thread printed and no `turn.started` | may have been sent | says `outcome_unknown` for each message, with the product's words, and the session goes on |

Each was seen with the real product, the command ended by the trial at that point and the thread asked afterwards what it had been told.
Ended before it printed anything, the message had not reached the thread; ended the moment the thread was printed, it had not; ended 450 ms after that, before `turn.started`, it had.
A call that printed no thread and names the step that asks for a turn (`turn/start`) in its last words is read as the third row all the same, one the driver itself ended at an interrupt, once its time was over or as its session was stopped among them; none was seen.
The thread printed is a `thread.started` line of that call, and no other line: a notice of the command's own on its standard output, of which none was seen, opens nothing.

What the product says of an environment or a thread it could not open reads `request outcome may be unknown`, and is the second row: it says so of the thread, no turn was asked for, and nothing was sent.
Read as the third, every signal of an account whose settings name an environment wrongly would be counted delivered.

## A message that was not sent

- **A turn runs in the thread already.**
  The product takes one message a turn and refuses a second: `Error: remote thread already has an active turn`, exit code 1, nothing printed, within two seconds.
  The driver holds the message and tries again after 5, 10 and 20 seconds and then every 60, and says once on the record that it waits (`turn_waits`); what the runner hands it meanwhile joins the same message.
  After two hours it gives the message back to the runner, `failed` with `start`, whose own next try begins the wait again.
  The turn that is in the way may be one this session began, one a session before it lost sight of, or one a person began in the same thread.
- **The call names no thread.**
  A call that has printed no thread ten minutes after it began is ended, and is `The product refused the turn.` with why, `failed` with `start`: nothing was sent, and the runner tries again after its cool-down.
  The real product named a thread 27 to 36 seconds after a call began; a call that prints nothing and does not end was not seen.
  At the console a call may wait for its process to begin ([ADR-0380](../../adr/runner-service.md)), which none of those ten minutes is: it keeps its place whoever stops it, and takes along what came meanwhile, in the order below; a message with a picture, and whatever came after one, a message to stop for among it, is the next turn's, since the runner counts what was taken from the oldest on.
  An interrupt, or a message to stop for, ends a call that runs and named no thread, and that is no refusal: the driver ended the call, the product refused nothing, and the record says so in a line of its own (`call_interrupted`).
  What the call carried is handed over again at once, in the same session, in one call with what waits, the words of whoever stopped it first: no cool-down is waited out, the account does not stand as `failed`, nothing is said of the product's version, and a try that a reset gave is not used up.
  A call that prints its thread as it is ended is no such call: from the thread on the message may have been sent, and it is never handed over again ([ADR-0384](../../adr/agent-sessions.md)).
  A call that named its thread is left alone, whatever its turn takes.
- **Nobody is signed in to the product**: `Sign in with ChatGPT and reopen Codex to use Cloud.`, exit code 1, is `failed` with `sign_in`, said with the product's words.
  So is what the `codex` driver reads as a sign-in that ran out, before a turn or as a turn's failure; that was not seen here.
- **The usage limit**, read by the words every driver reads one by, before a turn or as a turn's failure, is `failed` with `usage_limit`: the driver forgets what waited, and the runner keeps it for the agent's return.
  Not seen: the product said nothing of its allowance in any call, and no limit was reached.
- **No thread begins in the environment named**, the product says with the status for an argument it refuses, or for what is not there or not the caller's (the last two not seen), and with no reason:
  the record says before the product's words that the environment may be gone, or not the account's to use, with the address of its own page, or of the list where the id leads to none (`no_session`, `refused`), `failed` with `start`.
- **Anything else that printed nothing**, an argument the product does not take, a service it could not reach: `The product refused the turn.` with its words, and `failed` with `start`.
  The runner keeps the message and tries again after its cool-down.
- **The command is not there**, or no folder could be made for it: `failed` with `start`, said as every driver says it.

## A turn

- **`turn.started`** is when the message was taken.
  **`item.completed`** with an `agent_message` is what the agent says, with the product's word for where it stands in the turn as a fact (`phase`: `commentary`, `final_answer`).
- **What the agent runs there is not printed.**
  A turn in which the agent ran a command printed its messages alone: the record of a session under this driver holds what the agent says, and not the commands it ran or the files it changed.
- **`turn.completed`** ends the turn, and the driver says it over, for the messages of that call and those before it: what waits is the next turn's.
  The command ends with its turn; one that stays is ended ten seconds after, so that the next message is not kept behind it, which was not seen.
  A call is ended by being asked to, and by force two seconds after where it has not: the command may be a script in front of the program, as a registry installs it, which passes on what it is asked and cannot pass on that it was ended by force.
  The counts it carried were zero in every turn that was run, 0.180.0 among them: the driver then says no count, never zero ([ADR-0391](../../adr/transcript-and-usage.md)), and says nothing of an allowance, of which the runner then knows nothing.
  Nor does it say which tools were called: the driver says that (`tools: "unsaid"`), so that no turn is counted as one that called none.
- **`turn.failed`** after a turn began is said in the product's words, and is no end of what the turn was given: `failed` with `sign_in` or `usage_limit` where the words say so, and with `crashed` for any other, a model the provider does not have say.
  The session stays for the last two, the driver forgets what waited, and the runner brings the agent back to all of it ([a desk away](a-desk-away.md#a-message-a-turn-began-with)).
- **Anything else** the command prints is read by its shape and never run: a line or an item of a kind the driver has no reading for is said once ([ADR-0182](../../adr/runner.md)), a few kinds at the most, and an id that is no plain word is not kept.
- **Nothing here stops a turn.**
  The driver says `steer` false: a message sent during a turn is the next turn's, whatever its priority, and an interrupt ends nothing but a call that named no thread yet ([above](#a-message-that-was-not-sent)).
  It says so once on the record (`turn_goes_on`).
- **A session stopped in a turn** ends its call, asked first and by force two seconds after, and the turn goes on where the product works; the record says that the rest of it is not seen.
  Stopped with the thread open and no turn begun, or where the call's last words name the step that asks for one, it says `outcome_unknown`.
  Stopped once the turn is over, while its call stays, it says the turn over first.
- **A call that ends in a turn by itself**, its process fallen over or its machine asleep: the driver says how it ended, that the turn goes on, and `failed` with `crashed`.
  The runner brings the agent back as after any cut, in the words for a desk away ([A desk away](a-desk-away.md)), and that message is held, as above, for as long as the turn it lost sight of still runs.

## The model, the effort and pictures

- **The model** is said with the call that begins a thread, and the thread keeps it.
  One chosen later is kept by the driver for the next thread, and the record says so once for each in a session (`model_kept`): as it is chosen, as the thread is named where it was chosen while the thread opened, and as a session goes on with a thread begun with another.
  The product does not say which model a thread runs, so the driver says the one it began a thread with to the runner, which keeps it with the conversation (`begunWith` in its state) and says it to every session that goes on.
  What the driver says it runs with is the thread's model where that is known, whatever is chosen since, and nothing of a thread it did not begin.
  The console is told the same, of the session as it begins and with every heartbeat: the model the thread was begun with, `null` where none was said, until a thread is begun with another.
  Of a thread that was not begun here, the one the settings name or one kept by a runner before this rule, it is told `null` too, and never the model chosen, which that thread does not run: the accounts' list then names none.
  A new conversation takes it ([An account's own reset](an-accounts-own-reset.md)).
  A thread begun with a model the provider does not have fails each of its turns in the product's words, and a new conversation mends that too.
- **The effort** is said with every call.
  The product takes `low`, `medium` and `high` for a turn there and refuses another level, which the driver leaves unsaid: the thread's own then stands.
  The binary's own list names more levels than that, and the driver offers the three.
- **A picture** is a file the command reads: the driver writes it into its own folder under a name of its own, `picture-1.png`, never the sender's, and names it with `-i` by that name alone, from the folder the call runs in.
  No word of the folder's path is the command's, which splits what it is named at a comma.
  Every picture of a call's messages is handed over, of the kinds PNG, JPEG, GIF and WebP, and a name is free for the next call once its own is over.
  The flag takes every word up to the next option, so each picture has its own and an option follows the last.
- **A picture is said to be shown where it is handed over, and nowhere else.**
  The runner asks the driver to write the file before it writes the message (`keep` of [the driver](the-driver.md)).
  One whose file could not be written is named in the message as not shown, with the command that writes it where the agent works, `console agent signals me --files <number>`, and marked `unseen` on the record.
  A message is handed over with all of its pictures or with none: the runner writes it both ways, and where one cannot be handed on it goes in its other words (`unshown`), which say of each that it was not shown, with that command.
  A message with pictures is on the record once the product took it, and not as it is handed over, since only then is it known which of them the agent was shown.
  Where the driver was handed no folder to write in, it takes no picture.
- **A picture the product does not take holds up no message.**
  The product reads the pictures before it opens a thread, so a call it refuses for one sent nothing.
  The record says so with the product's words (`pictures_refused`), and the driver hands over again at once, in the same session, what the call carried without its pictures, each named as not shown with the command beside it.
  It refuses one in three forms that were seen, each with code 1 and nothing on the standard output:

  | What it says | Of what | What the driver does with the next picture |
  |---|---|---|
  | `Error:`, the system's words and `(os error 2)`, with nothing between | A file it could not read | Hands over none, by any session, for as long as that runner runs: that is the machine's doing, and true of every picture |
  | ``Error: unsupported image `image/png` `` | A file that holds no picture, or the signature of one alone | Hands it over |
  | `Error: failed to decode image at picture-1.png: …`, with the causes under it | A PNG whose data does not unpack, or is too little for its size | Hands it over |

  A refusal in other words, of a call that carried pictures, printed nothing and named no thread, may be for a picture in a form nobody has seen: it is tried once more without them in the same way.
  Not where the words are of something the driver knows: the sign-in, a usage limit, a turn that runs already, the step that opens the thread, the thread, the environment or the effort.
  Where the call without them is refused too, the pictures were not why: the message is the runner's again, with its pictures, after its cool-down.

## Signing in, and setting a machine up

The binary signs itself in on the runner's machine, as under the `codex` driver, and renews its sign-in by itself: the runner holds no credential of the provider's.
`console agent setup --driver codex-cloud` looks for the `codex` command, and for no browser; a setup that is told no driver never chooses this one.
It says once, as a note, what it cannot see from the runner's machine and stops for none of it: that the account's settings are to name the environment, and that the `console` command is needed where the agent works, installed and signed in as the account.

## What the command refuses

What the real command answered, each with nothing printed on its standard output; the stand-in of the tests (`runner/testing/codex-cloud.ts`) refuses the same in the same words.

| Asked | Its answer | Exit | Under the driver |
|---|---|---|---|
| A second message while a turn runs in the thread | `Error: remote thread already has an active turn` | 1 | Held, and tried again |
| With nobody signed in | `Sign in with ChatGPT and reopen Codex to use Cloud.` | 1 | `failed`, `sign_in` |
| `--env` with an id the provider does not know, half of one's (`asenvcfg_…`) and the running machine's own (`CODEX_ENVIRONMENT_ID`) among them | `thread/start failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 3, .. }` | 1 | `failed`, `start`, with what to look at; the last two are never said |
| `resume` with a thread the provider does not know | `thread/resume failed: mutation outcome unknown; do not automatically retry: ... RpcStatus { code: 3, .. }` | 1 | A new thread begins |
| `resume` with no id of a thread | `Error: remote resume requires a thread UUID` | 1 | A new thread begins |
| `-m` or `--env` beside `resume` | `Cloud resume uses the thread's saved environment and model` | 1 | Never said: the driver names neither there |
| `--env` with no id | `Error: --env requires a saved environment ID` | 1 | Never said: the settings take no empty name |
| `--effort` with a level other than the three | `Unsupported --effort level for --cloud. Try low, medium, or high.` | 1 | Never said: left out |
| An option of a run on this machine, `-s` say | `--cloud cannot apply local provider, profile, permission, or worktree options` | 1 | Never said |
| `-s` beside `resume` | `error: unexpected argument '-s' found`, with the usage | 2 | Never said |
| No words on the standard input | `No prompt provided via stdin.` | 1 | Never said: a message has words |
| A picture with no option after it | The dash is read as a file, which is not there | 1 | Never said: an option follows |

## What was seen run, and what was not

- **Run by hand** with the real product, signed in (0.180.0-alpha.5.1, Windows, 2026-12-28), each call from an empty folder: a thread begun and gone on with; a message of 75 KB on the standard input; a picture with a thread begun and two with one gone on with; a turn that ran a command; a turn that failed for its model; every row of the table above;
  the client ended before it printed, as the thread was printed and 450 ms after, and the thread asked what had reached it; and a second message tried four times during a turn of 45 seconds, refused three times and taken once the turn was over.
- **Run through the driver** with the real product, the same build, the driver alone with no runner and no console, 173 seconds in all:
  a thread begun, 27 seconds before the product named it, and a turn in it; a turn of half a minute with a second message, a message to stop for and an interrupt sent into it, said once as not stopped and taken as the next turn;
  another session of the same thread held meanwhile, tried at 5, 10 and 20 seconds and taken at the fourth try; a session stopped in a long turn, and the session after it held until that turn was over, to which the agent then said what the lost turn had ended with;
  a picture, named `picture-1.png` in the driver's folder, of which the agent said the colour; another model chosen for the thread, said as kept, and another effort, taken; an empty home for the product, read as nobody signed in;
  and a conversation the provider did not know, in place of which a thread began, 36 seconds later, with the same message.
  Every call ran in the driver's folder with no variable handed to it, and left nothing there beside the picture the driver wrote.
- **Held by tests** that call nobody (`codex-cloud.test.ts`, `runner-codex-cloud.test.ts`, `drivers.test.ts`), against the stand-in: each row of both tables, the runner's delivery over the driver as it ships, and what the command prints read as hostile.
- **Read again**, byte for byte, for the stand-in (the same build, the same day, each refused before a thread opened): nobody signed in, `-m` beside `resume`, an `--env` the provider does not know, and a picture that is not there.
  Each stood on one line that begins `Error: `; the last is the system's own words, in its language, before `(os error 2)`.
  And a day later: a file that holds no picture, the signature of a PNG alone, a PNG whose data does not unpack, and one with too few rows, in the two forms of the table above; a whole PNG, JPEG, GIF and WebP each got past them, to the refusal of the environment.
- **Seen in a real environment** (2026-12-31), made at the product's page as the account's page leads: the agent there installed the command, on Node.js 24.22.3, and put the line into the environment's install script as a draft;
  it stopped before the line's second half, a push to a default branch that the person's words did not speak of, and did all of it once they did: the desk pushed, its repository named at the console.
  The product's network answers for an address of a tunnel (`*.trycloudflare.com`) itself, `Your request was blocked.` with 403, whether every site is open or the address is named among the additional domains: a console is reached from there at a domain of its own.
- **Run by a console** that keeps the runner itself, on Linux, with 0.180.0 (2026-12-31), for an account whose settings named that environment by its whole id:
  a thread begun and gone on with, the first answer after a minute and the next after twenty seconds; the agent signed in as the account by the environment's variables, a file written, committed and pushed to the default branch with the product's own right to it, and there in the next turn of the thread.
  A new thread began in `/workspace`, beside the desk and with none of its instructions, on the machine as it had been published: the desk at that day's commit, on a branch `work` that followed none, without what was pushed since.
  Half of the environment's id, and the running machine's `CODEX_ENVIRONMENT_ID`, another in every thread, were refused as the table says; with an id the driver dropped then, a turn ran to its end in the product's default machine.
  A whole id one letter off was refused as the thread began, and the account's page said that the environment may be gone, with its address; with the right one back in the settings the next message was answered.
  After a reset a new thread began with the line that brings its desk up: the desk stood on `main` with the last push in it and its `AGENTS.md` was read, the first answer after 80 seconds with the install among them, the next after ten.
- **Not seen**: a usage limit, and what the product says of one; a sign-in that ran out; a call lost to the network, whose words are not known; a call that names no thread and does not end; a turn of hours; subagents; the driver on a Mac; an agent account at work on a task of a board under it.
  The words of the unknown outcome that the tests use are invented.
