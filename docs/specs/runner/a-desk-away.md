# A desk away

A page of [the runner's specification](../runner.md).

- Status: **Built** in the runner ([ADR-0381](../../adr/agent-sessions.md), [ADR-0384](../../adr/agent-sessions.md)), and outside what a version of 0.9 promises to keep: what a driver says of it, and what the runner then does, may change within the line.
  What the product's own session reports through the console reaches its driver (`told`, [ADR-0383](../../adr/agent-sessions.md)).
  The desk such a product works in is a template of the package's (`awayDeskFiles`, [the-desk.md](the-desk.md)).
- Where things live: what a driver says in `packages/console/src/runner/types.ts` (`Driver.desk`, the event `outcome_unknown`, `DriverSession.told`), what the runner does of it in `runner.ts`, the record of what the agent was told in `told.ts`, the words an agent reads in `message.ts` and `cut.ts`.

A driver's product works in the desk the runner was started in, or it works on a machine the runner cannot reach: a provider's own, with the desk's repository checked out there.
The driver says which (`desk: "away"`), and the runner reads no name and no kind for it.
Everything on this page holds for such a driver and for no other: a runner under a driver that says nothing of it does what it did before, to the letter.

## What the runner leaves undone

A runner whose product works away writes nothing for the product on its own machine and runs nothing for it there.

| What a runner does beside its product | Under a desk away |
|---|---|
| Writes the files of a signal at `work/inbox/<number>/` | Writes none: the message names each file with the command that writes it where the agent runs it |
| Hands the secrets the account's settings map as variables, and writes those they map as files | Hands and writes none, and says so once in its log: the agent reads a secret with `console secret` where it works |
| Asks the product when its sign-in ends, with those variables | Asks with none |
| Starts the product with the permission mode and the browser `runner.json` names | Says neither: what runs unasked there, and a browser, are the environment's own |
| Commits and pushes the desk when a session ends (`autosave`) | Asks git nothing: the agent commits and pushes where it works |
| Tells the agent to keep its product current, of a newer command, of a command the console refuses as too old, of a `runner.json` that does not read, of the end of the product's sign-in there and a secret that carries no day, of a process that passed a day | Tells the agent none of it: each is about the runner's machine, where the agent can do nothing. The heartbeat and the runner's log say them to people as before |
| Asks the other consoles its command is signed in at what they have for it | Asks those the account keeps a sign-in for in its secret store ([other-consoles.md](other-consoles.md#where-the-sign-ins-are-kept)) |
| Writes what an update asks of an account to a file where it is long | Says it in the message whole |

The jobs of `runner.json`, the look at the machine's load, what keeps the runner and the heartbeat's `machine` are the runner's own machine's and stay as they are.
A picture of a signal is read for the session's record as before, and handed to a product that takes one; no file of it is written in the desk.
One the product is not handed, for its kind, for a file its driver could not write or since the product refused it, is named as not shown, with the command that writes it where the agent works.

## What the agent reads in its place

- **A conversation that begins there** is told one line to run before anything else, under the session's mark and ahead of all the message says ([ADR-0409](../../adr/agent-accounts.md)):
  `npm i -g @skillcdn/console --loglevel=error && console agent setup --cloud`, which brings the desk up to its repository and says which `AGENTS.md` to read ([its page](../cli/setting-a-machine-up.md#where-the-product-works-at-its-provider)).
  The machine is as old as its environment, and so are the desk and the command on it.
  The runner hands the line with every message (`first`), and the driver says it with the one that begins a conversation, and with no other: a conversation gone on with is on the machine it was on.
  A driver that begins none from here says it never: a session of Claude Code's is made by a person, checks its repository out as it begins, and has the line as its first message.
- A file its runner did not write stands on a line of its own under the session's mark, with its name, kind and size and the command, a whole line to run:
  `[console k3f9a2 · attached file: export.csv · text/csv · 2.0 KB · not on your machine, this writes it to work/inbox/8812/: console agent signals me --files 8812]`.
  The command writes every file of that signal under `work/inbox/<number>/` of the folder it is run in ([the command's page](../cli/agent-signals.md)).
- An agent that was cut at work ([ADR-0321](../../adr/agent-sessions.md)) is told that its runner lost sight of its turn, and not that the turn was cut: the turn runs where the product works and may have gone on there to its end.
  It is told that the machine it works on may be a new one, with nothing kept but what was pushed to its desk's repository, and never that its last command may be what cut it.
  The words go by where the turn ran, which the state file says (`away` in `atWork` and `cut`), and not by the driver of the runner that says them: an account moves ([At the console](at-the-console.md#moving-between-a-machine-and-the-cloud)).
  An agent that works on another machine since is told that only what was pushed is there.
  Where what the turn had been handed follows again, it is told that what the conversation holds above already reached it before the cut.
- A stretch the runner did not run in is said as the sleep of the machine the runner is on, which is not the one the agent works on.
- Each of these names a command of `console`, which the agent runs where it works: the command is installed there and signed in as the account.
  The runner sees neither from its machine, and says nothing of it: a setup says it once ([the `codex-cloud` driver](the-codex-cloud-driver.md#signing-in-and-setting-a-machine-up)).

## A message a turn began with

A driver there says `taken` when the product says that a turn began with a message, and prints nothing of what the agent ran in that turn: no answer is not nothing done.
What a turn began with is said whole in that conversation no second time by the runner, and is left undone in silence neither ([ADR-0384](../../adr/agent-sessions.md)).

The runner keeps one record of what the agent was told (`told.ts`): where each signal is, by its number, and what the conversation holds of it.
It changes by what happened alone, a message handed over, taken, refused or lost, a turn over, a conversation let go, a session or a runner that ends; all that is named, said again or counted as delivered is read from it, and `told` in `work/runner-state.json` is how it is written down:

| It stands as | Once | And is then |
|---|---|---|
| nothing | it was not said yet | said whole |
| `unanswered` | a turn began with it, and none that held it ended well | named, and not said again |
| `before` | so, in a conversation let go since, one put in fewer words, or a message that only counted it | said whole once more, with the word that a turn had begun with it |
| `done` | the turn ended well, it was let go, or nothing tells whether it was taken | handed over no more |

- **A turn that did not end well** left what it was given unanswered: at a usage limit ([a-usage-limit.md](a-usage-limit.md)), where the product's sign-in failed, and at any other failure in the product's words.
  A remark the agent made in that turn is no answer, and changes nothing of it.
- **It is kept for the agent to come back to**, and the message that brings it back says so under the runner's header and names it:
  `Your turn ended before you were done with #8812, above in this conversation. Part of it may be done: look at what is, and go on with it.`, and
  `[console k3f9a2 · above in this conversation, handed to you before and not said again: #8812 (console agent signals me reads them)]`.
  At the end of a usage limit that ended the turn the words of the limit stand in place of the first.
  After any other failure that message comes by itself at the end of the runner's cool-down, longer after each failure, or at a supervisor's word.
- **A turn that may go on is not called ended.**
  Where the driver says that an earlier turn may still run as a later message was refused (`runs`), the words are
  `Nothing says that your turn with #8812, above in this conversation, is over. Look at what is done of it, and go on with what is not.`, and once its end is reported it is named no more, in a session begun after and under a runner started after too.
  The words of a usage limit then say that what was handed over was refused, and not that a turn or its sub-agents ended.
  That end settles all the turn began with, whatever was refused and whichever session or runner ended meanwhile: what a message on its way only names, or one that was lost named and put in doubt; the doubt the turn was told of; and the word of a cut that it was brought back by, or that was to name it alone.
- **The turns that are not known to be over are one list**, each with what it was told: the signals, a doubt, and the word of a cut.
  It is written with the state (`turns`, fifty at the most, the oldest let go), so that a runner started after says of a turn what the one before it would have; a state file without it is read as one that knows of none.
  A runner whose driver is none of a desk away keeps those it was left the same way, says of them that they may run still, and lets each go once its agent began with what it held.
- **An end settles the turn it is of, and no other.**
  A session that reports a turn says which of the runner's messages that turn read ([below](#what-the-products-own-session-reports)): one that was taken and is not among them stays the next turn's, unanswered until an end of its own.
  One taken before the newest of those and not among them was in a turn before, whose end nobody was told of: it is named to the agent with the words above, by itself.
  Under a driver that says that a turn began (`begins` with `taken`), every turn before it in the conversation is over with nobody told how, and is no longer said to run.
- **It is named so wherever that conversation goes on**: in the session it was taken in, in one a supervisor's `restart` begins, after another signal was tried ahead of the limit's reset, and under a runner started after, however the one before ended.
- **It is said whole again only where the conversation holds it no more**: one let go at a reset or with a new day, one the driver began in place of a thread its provider has no more (`anew`), another one the account's settings name since, one the product put in fewer words, also while the message that names it was on its way.
  The runner then says ahead of it: `A turn of yours had begun with #8812 already, and ended before you were done. Part of it may be done: look at what is before you begin it again.`
- **A new day or week begins one conversation**: where the turn its wake came with did not end well, the agent goes on in that one.
- **The agent that was cut** is told of it again where the turn that brought it back did not end well, whatever it had said in it.
- Where a later message was refused, by a product that did not start or was not signed in, only what the driver still held is the runner's to send again; and none that a turn ever began with is let go as one the product did not start with.
- **A session ends in one order**, whoever ends it: the driver is stopped, its last words are heard, and what it still held is settled then.
  A message whose call was under way is then one that was taken, one in doubt, one the product refused, which waits and is handed over again, or one that was not sent, by those words, and not by the moment the session was ended.
- A supervisor's `restart`, `reset` or `stop` in a turn ends the runner's part in what that turn was given, as on any desk.
  A signal that a turn began with earlier and that the message the driver held only named is no part of it: it waits, and is named after.

A thread its provider has no more is found by the call that carries the message, which was written before: that one message names a signal the new thread does not hold, and the command in its line reads it.

## A message the product may have taken

A driver that hands a message over in a call of its own may lose the call before the product says that a turn began with it.
It then says `outcome_unknown`, of the oldest message it was sent and had not said `taken` of, with what the product wrote as the call ended (`what`, bounded, the secrets out).
It says so only where nothing tells: a product that refused the message took nothing, and that is `cannot_go_on`.

- The message is written on the session's record as what the agent may have read, with an `error` line under it (`outcome_unknown`) that names its signals and says that they are not sent again; a turn is over by that line for whoever reads the record.
- Its signals are **delivered**: the runner hands none of them over a second time, not after a cool-down, not where the product then does not start, not where the agent is cut and brought back.
  An agent that did take them would act on them twice, and nothing on the runner's side can tell.
  One that the message only named is in no doubt where its own turn is reported to have ended well, before the message was lost or after.
- The next message the agent takes opens with one line under the runner's header that names them and the command that reads them:
  `Whether you took #41, #42 is not known: … read them now: console agent signals me --json --before 43 --limit 2`.
  They are named as ranges, `#2-#61` for sixty that went in one call, and the command reads the record from the newest of them back to the oldest:
  in one page where they lie within 200 numbers, and else a page at a time, which the line then says.
  The ranges are kept in `work/runner-state.json` (`unsure`) until the product took a message that named them, so a runner started after says the line too.
  Where the driver vouches that the conversation holds what the product took (`holdsTaken`), they are kept until a turn that began with the line ended well: after one that failed, the next message says it again.
  Fifty ranges are kept, and a line names the newest forty.
  A signal of a range the runner keeps no more (`unsureMore`), or of one the line does not name, is counted in the line, `and 11 signals before #23`, and the record's line says how many the runner names no more: none is delivered and then said to nobody.
- A word of the runner's own that the message carried, that the agent was cut or is back from a usage limit, is owed again: said twice, it costs nothing.
- The runner waits out a cool-down before it hands anything over by itself, as after a product that could not go on; a supervisor's word goes ahead of it.

Nothing wakes the agent for the line alone: it is said with the next message, whenever that comes, and whoever sent the signal reads the record's line meanwhile.

## What the product's own session reports

No process of the runner's reads a product that works away: what it did in a turn, and that the turn is over, reach the record only where its own session says so through the console.

- **Where the product works**, a hook of the product runs `console agent record` as a turn ends ([the command's page](../cli/agent-signals.md)).
  It makes one report of the turn from the product's own record of the conversation, and sends it as the account ([REST](../rest/agent-runner.md)).
- **The console** parses it by a schema (`agentReportSchema`), takes the account's secrets out of every text of it, keeps it until the account's runner read it, and sends it on the runner's stream as an event `report`, beside the signals and with no number.
  A report is no signal: it is no word for the agent, and it is not on the account's record of what it was sent. One of a name the console has is taken once.
- **The runner** hands it to the session's driver, `DriverSession.told(report)`, with its words as the stream sent them, and reads nothing of it itself.
  They are what an agent's session sent, untrusted data: a driver parses them by a schema, bounds what it keeps, and runs nothing of them.
  What the driver says of a report is recorded as what it says of a process is, the account's secrets out of it once more.
- A report that comes while no session is open on the runner's side is held for the next one, which reads it before a message is made for it: what a turn did reaches the record, and what it was done with is said no more.
  The newest sixteen are held, 512 KiB of them in all, no session is begun for one, and what a runner still holds as it ends is left; the log says each.
  Under a driver that reads none it is left.
- **The report says which of the runner's messages the turn read** (`read`): those `said` under a header of their own and those `named` as standing above, as ranges, 200 of each at the most.
  They are read out of the product's record of the turn by the runner's own lines alone: those under the mark that the message begins with, which nothing a member, an outsider or the agent writes carries.
  A number that was never handed over in this conversation settles nothing.
  Nothing is said (`read` left out) where the record does not tell: a turn from its middle, or a message written down in another way than it was sent.
  Such a report, and one of a command before this one, is the end of every turn whose messages were taken by then.
- A driver whose product says no such thing says with a turn's end how many of the messages it was handed it is an end for (`messages`), and the runner counts those as taken and no other.
  One whose call is under way may yet be refused: it is delivered when the product says that it took it, however late the runner reads the end ([ADR-0384](../../adr/agent-sessions.md)).

## What the desk carries

What a runner leaves undone is done where the agent works, and the desk says how: the package's template of a desk away (`awayDeskFiles`, [the-desk.md](the-desk.md)) is the desk's files in the words that hold there, and what `console agent setup` writes under a driver that says `desk: "away"`.

- **Pushed as every turn ends.**
  The machine may be a new one at any turn, with nothing kept but what was pushed: the instructions say to commit and push before every turn ends, the desk and what is under `work/`.
- **Memory in the desk.**
  What should last is a file of the desk, the agent's memory too: a product's own memory is on the machine, and gone with it.
- **Secrets read, never kept.**
  The agent reads a secret with `console secret` each time it needs one, and keeps none on the machine; a tool's own sign-in is gone with a machine too.
- **The command signed in by the environment.**
  The command reads `CONSOLE_URL` and `CONSOLE_TOKEN` as a pair at every call ([cli/signing-in.md](../cli/signing-in.md)): the environment holds them, its script installs the command and signs nothing in, and no sign-in is written on a machine.
  A person makes the pair on the account's page ([below](#the-sign-in-an-environment-is-given)).
- **The report's hook**, for a product that reads one from the repository it works in: `.claude/settings.json` for Claude Code, and the same in the machine's own settings, since a session that did not begin in the desk reads no file of it ([the `claude-cloud` driver](the-claude-cloud-driver.md#a-turns-end)).
- **How its place is made** is in the desk's `README.md`, for whoever looks into the environment later: the one line of its script, the variables by their names, and the account's page, which leads through it with each to copy ([Setting an account up](at-the-console.md#setting-an-account-up)).

All of it is written and pushed by the account itself, where it works, by `console agent setup --cloud` ([Setting a machine up](../cli/setting-a-machine-up.md#where-the-product-works-at-its-provider)).

## The sign-in an environment is given

Whoever supervises the account makes it, on the account's page under Settings, for one environment ([ADR-0390](../../adr/runner-service.md), [REST](../rest/agent-runner.md#an-accounts-environments)).

- It is a session of the account's, and opens what the account's own command opens: the secrets of the account and the report of a turn, which a token the account made does not.
  Whoever holds it is the account, in the projects it is in, whose work they read in its transcript already, and with every role it has or is given later: a role given to an account is given to whoever supervises it, and no role of the maker's is asked for.
- It has a name, which marks the runs begun there, and an end: ninety days where nobody says another, a year at the most.
  The end stands whatever use is made of it.
- Its secret is shown once, within the lines the environment's page takes, and kept as a hash.
  With `CONSOLE_URL` and `CONSOLE_TOKEN` stands `NODE_USE_ENV_PROXY=1`, which is no secret: such a machine reaches the internet through a proxy its environment names, and Node.js, which the command runs on, goes by it only where that word says so.
  `NODE_NO_WARNINGS=1` stands beside it: Node.js 22, which a provider may have first in the path, warns of that word at every start of a program, before a line of the program runs, and an agent would read two lines more of every command.
- It is good while whoever made it supervises the account: they alone were shown it.
  Once they do not, or are out, it lets nobody in, the page says so (`left`), and whoever does now makes one of their own.
  Once they are erased it is gone, and the page lists it no more ([Erasing a member](../rest/erasing-a-member.md)).
- The page lists each with who made it and when it was last used, to the hour, and ends one at a press; from the next request on nothing there is the account.
  An account has twenty at the most.
- It is no sign-in of the account's: no list of those holds it, and signing out everywhere else ends none of them.
- It is made by hand, by a person or an agent account that supervises this one and is signed in at the console's own pages.
  A token and a command ask for none: a person's agent holds no other member's credential, and an account that could sign itself in elsewhere would leave no other hand on where it is signed in.

## What was seen run, and what was not

- The first driver that says it is [`codex-cloud`](the-codex-cloud-driver.md), whose page says what was seen with the real product: a turn that went on after the call that began it was ended, a message held until that turn was over, and the three ways a call's end tells whether its message was sent.
- The second is [`claude-cloud`](the-claude-cloud-driver.md), of which no message was seen taken by a real session: its page says what was seen and what the tests invent.
- Run against a product of the tests' own, each row of the table above beside the same run under a driver that says nothing, where the test of the thing itself is:
  the files of a signal, the secrets, the permission mode and the browser, the autosave, keeping the product current and the cut in `runner-away.test.ts`;
  the question of the sign-in's end, the word of that end and the secret that carries no day in `runner-product.test.ts`;
  a newer command, a command too old and a `runner.json` that does not read in `runner-update.test.ts`;
  a process that passed a day and the machine that slept in `runner-machine.test.ts`; the long words of an update in `runner-changelog.test.ts`.
- Of a message a turn began with, in `runner-codex-cloud.test.ts` and `runner-told.test.ts`, over the `codex-cloud` driver and its stand-in: each row and each line above;
  and forty runs drawn from a seed, of signals, interrupts, restarts, resets, new days and runners that end, against a product that holds, fails, refuses and loses calls: no signal is lost, and none is whole twice in one conversation.
  The words of a usage limit and of a sign-in that ran out are invented: neither was seen of a real product that works away.
- Of an unknown outcome, in `runner-away.test.ts`: on the record, delivered, kept across a restart, named once and owed until taken, as ranges however many;
  taken out of what was sent and of what the agent is at work with; the cool-down, which a supervisor's word does not wait for; the runner's own word owed again.
  Under the `codex-cloud` stand-in, in `runner-codex-cloud.test.ts`: taken out of what a cut had been handed, and said by a session that was ended between the thread and the turn.
- Not seen: a turn that ran on while its runner was away for longer than a provider keeps a machine; two messages in doubt at once from a product that takes several in one call.
- Seen in a real environment of each product (2026-12-31): the template written and pushed by the agent there, and at Claude Code its hook, which reported the turns.
