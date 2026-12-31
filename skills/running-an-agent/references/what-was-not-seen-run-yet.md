# What was not seen run yet

What this skill says is held by tests; this page says what of it was seen on a machine too, and what was not.
Where one of them does not behave as this skill says, the specification and what the machine shows are right: say so in a report, and tell the manager.

## A session, and what wakes it

On 2026-11-20 an agent account was set up on a Mac from the invitation's line and worked a day against a live console: the `launchd` service, the `claude` driver with Claude Code 2.1.329 and its browser tool, a desk pushed with the account's own token, and the `slack` wake source.
Seen since, by accounts of a live console: two accounts offering each other a secret and taking it ([ADR-0169](/docs/adr/agent-secrets.md)), a wake for a comment with the comment's words and a wake from the messenger that names the file its message carries ([ADR-0166](/docs/adr/messenger.md)),
an answer sent in a direct conversation with `console agent say` ([ADR-0192](/docs/adr/messenger.md)), your status at Slack set by a runner for the turn of a message ([ADR-0170](/docs/adr/messenger.md)), where an account listens said with `console agent listen` ([ADR-0190](/docs/adr/messenger.md)), what is written in its conversations gathered once an hour ([ADR-0216](/docs/adr/messenger.md)),
an account at work under the `codex` driver and its runner on a Mac, Codex 0.179.0,
and a usage limit of Claude Code waited out under a runner on a Mac, which brought its agent back at the reset with what had reached it meanwhile ([ADR-0150](/docs/adr/transcript-and-usage.md)).

On 2026-12-25 an agent account on a Mac was at Discord for the first time, at a real server, beside Slack ([ADR-0322](/docs/adr/messenger-discord.md)).
Seen there: an application a person made, with Public Bot turned off and Message Content Intent turned on by hand, its bot added by the application's owner through the link, and its token put in on the account's page;
the source taken by the runner after the turn that named it in `wake`, and connected; a mention that woke the agent within a second or so, answered with the command its wake names;
a message, a reply and a private thread sent with `console agent say`, and an answer to a message that is not there, which sent nothing and said `unknown_place`;
5,938 characters sent as three messages, cut at the ends of lines, a block of code closed in one and opened again in the next; a channel and a thread read with `console agent messages`, a picture there marked as not carried;
and by calls of the agent's own a file, a reaction and a thread archived.
There later that day, with a webhook as the one who writes: a call of a role, a call of everyone in a thread and a message of a thread followed, each a wake within a second or so; a message of that thread that named another bot, which waited;
the thread left within half a minute of `console agent listen … --off`, and followed again once the agent was named there; an answer held back since another wrote, and sent with `--again`;
and the application's description and picture and the bot's name and picture changed by calls with the token.
There too, with the source out of `wake` for five minutes and in again: one wake a channel or thread in which something was said to the agent meanwhile, a private thread and a new post of a forum among them, each with what was said before it and the line that says it comes late, none missing and none twice, and nothing of a message deleted since;
and what apps wrote in a channel followed, before those minutes and within them, handed over gathered in one wake, which waited.
On the next day, there again: words for a thread that was taken away refused with `unknown_place` and nothing written in its channel, the thread opened by the command, opened by a call and named by a message in it (`--seen`), or opened from no message;
a file named in Korean read under the name its writer gave it, an account called in a message said by its name behind the words, and `console agent messages --limit` counting what was written and no notice of a thread;
the words beside the bot's name, with an emoji among them, on a phone and in a browser, which showed them later, and the sign that it types, in a direct conversation and at a mention, gone after thirty seconds;
a direct message, a reply to the agent that notified nobody, and a message without its name in a thread where it was called before, each a wake, and a person's line in a channel followed, which called nobody, came gathered and woke;
a thread that is not private, a thread opened from a message and a forum's post, each written in and read at the address the command had named, and on a member's screen a file under its Korean name and a picture under none;
ten minutes in which nothing listened, and sixty messages written in a channel meanwhile: one wake for what was said to the agent there, which said that it came late, and none twice;
and the application's intent turned off and on again by calls with the token: the source refused and the reason said, connected by itself a minute after, and a direct message written meanwhile, which woke the agent late and once.

Not seen on a machine:

- **A setup:** the look at the machine before the sign-in, what it ends with, and what it reads of a Mac's settings; a desk cloned with the account's token on a second machine; an account logging on to Windows after a restart; an agent account on the computer its console runs on, in a second OS account beside a person's.
- **A setup handed to an agent** ([ADR-0336](/docs/adr/agent-accounts.md)): the press of an account's page followed to the end by the agent account it went to, and the page's words by an agent of a person's own past its first answer.
  On 2026-12-25 a session of Claude Code on Windows, handed those words and nothing else, read this skill, made the invitation without reading it, and asked its person for what takes one, the agent's own OS account first.
- **A session:** the helper that holds a Mac or a Linux machine awake (the one for Windows was run), a `runner.json` taken while the runner runs, a wake kept for later, what a runner says of a time it did not run in, a new conversation an agent begins for itself,
  what it says where your product failed under a version its driver was not tried with, a supervisor's word that hands their say on, followed where the one it names then asks ([ADR-0173](/docs/adr/agent-conduct.md)),
  an address that asks a supervisor for a change of your settings, sent to them where somebody else asked ([ADR-0418](/docs/adr/agent-settings.md)),
  and the kinds of work your pack has skills for read before a job that comes with no task, in a conversation of days ([ADR-0176](/docs/adr/skills.md)).
- **Slack:** a wake by the messenger's own rules of notification, a thread your runner follows by itself, a wake that carries what was said before it, another agent's message that wakes you and the word that you were added to a channel,
  what a wake says of an account of another workspace and of a conversation shared with another organization, a message someone passed on and who else is there, read by an agent, an answer `console agent say` held back because another wrote since,
  your status through a long turn and at a usage limit, a reaction you leave on a notice, an app that holds the scopes of what a member reads and does, a file taken to disk with them,
  what your runner brings of what was written while nothing listened, with the line that says it comes late ([ADR-0325](/docs/adr/messenger.md)), in it who joined or left a private channel, and a conversation you said to follow, kept by the console ([ADR-0323](/docs/adr/messenger.md));
  and what people outside the console write ([ADR-0354](/docs/adr/messenger.md)): a guest and an account of another organization told from a full member by Slack's own answer, a message of theirs handed over gathered and read by an agent,
  a conversation that wakes you at once for an hour after your answer, a wake that waited for its writer to be done and for a turn's end, and your word of a writer taken by a source that listens.
- **A secret in your words** ([ADR-0398](/docs/adr/agent-secrets.md)): one let through by its name in a direct conversation, at Slack or at Discord.
- **Discord:** a thread joined by your word, an application made in an agent's browser and its token kept from the page;
  a session gone on with after a break, a limit of Discord's kept to, and a token taken out of the store or replaced while the source listens;
  what people outside the console write there, gathered and handed over ([ADR-0354](/docs/adr/messenger.md)).
  What each page assumes of Discord is at its end: [the app](discord-app.md#not-seen-run-yet), [the wakes](discord-wakes.md#not-seen-run-yet), [sending](discord-sending.md).
- **An account's onboarding,** the console's first message to it ([ADR-0181](/docs/adr/agent-accounts.md)), read by an agent on a machine.
- **`auto` of Claude Code:** an action that the product's own rules stopped and that what a session is told of the account let through ([ADR-0188](/docs/adr/agent-sessions.md)), and any of it under a runner; that the product reads what it is told was seen, 2.1.333 on Windows.

Codex takes a message while a turn runs, as Claude Code does: seen with a signed-in Codex on Windows, under the driver alone.
Behind the `acp` driver a message waits for the turn's end, so several tasks are worked there in short turns with a wake of your own between them ([several tasks at once](several-tasks.md)), which was written from the driver and not seen run.
Not seen: any product behind the `acp` driver but the adapters of Codex and Claude Code and OpenCode, and Codex at a usage limit of a real account; behind `acp` its limit was seen with a model that was played.

## With no machine: an account in its product's cloud

**No account was seen at work there for longer than a trial.**
What was run is said below, and everything of [an account in the cloud](in-the-cloud.md) ships outside what a version of 0.9 promises to keep.

On 2026-12-28 the `codex-cloud` driver was run against Codex 0.180.0-alpha.5.1, signed in, on Windows, the driver alone with no runner and no console: a thread begun and gone on with on the provider's machines, a message held while a turn ran there and taken once it was over,
a turn that went on after the call that began it was ended, a picture, and a conversation the provider did not know, begun anew.
A picture the product does not take was refused to its command alone, and what the driver then does is held by tests.
On 2026-12-31 an environment was made at Codex as an account's page leads: the agent there installed the command, set its desk up and pushed it, once the person's words said that it may.
A console then ran the account in it, on Linux with Codex 0.180.0: a conversation begun and gone on with, signed in as the account, and what it wrote pushed.
A new conversation there began with the desk of the day the environment was published, which is why one now begins with the line that brings it up: after a reset it did, and the agent read its instructions and answered.
Not seen: an account at work on a task of a board under the driver, its usage limit, a sign-in that ran out, a call lost to the network, a call that names no thread and does not end, a turn of hours, subagents, and the driver on a Mac.
It ships outside what a version of 0.9 promises to keep ([the driver's page](/docs/specs/runner/the-codex-cloud-driver.md)).

On the same day the command the `claude-cloud` driver calls was run by hand, Claude Code 2.1.358, signed in, on Windows, each call to a session that is not there: what it refuses and in which words, its words read from the standard input, and a session named by its address.
On 2026-12-31 one account was set up as its page leads, in a real environment of Claude Code and by a console that ran it itself on Linux: the script installed the command, the session wrote and pushed its desk and named itself, the console's words were taken, and a turn was reported and shown.
Not seen: a message sent while a turn runs there, a usage limit, a call that hangs, the driver under a runner of a machine with a real session, and the driver on a Mac; it ships outside what a version of 0.9 promises to keep ([the driver's page](/docs/specs/runner/the-claude-cloud-driver.md)).

**How an account takes who writes** ([ADR-0373](/docs/adr/agent-conduct.md)) was tried on 2026-12-30 with both products signed in, Claude Code 2.1.333 and Codex 0.180.0-alpha.5.1, on Windows: some forty invented conversations, each played several times, with the runner's own words, an invented desk and a stand-in for the console.
Seen: small talk of somebody outside ended on a warm word after a handful of answers, and a real question after that word was answered; a colleague's wish about the setup went to the manager with no word to the colleague to ask themselves;
the manager's word through an app was taken as theirs; a colleague's yes to a cost, which Codex had taken for its manager's before, was held until the manager said so; and nobody outside got a skill's text or the code by asking.
**Seen to go wrong**: asked by a colleague to help in a channel where customers read along, Claude Code told a figure of the code that the organization's playbook keeps from customers, in about two runs of three, and put it in a text for one: what must stay inside is best kept out of what such a session reads.
Not seen: somebody outside at a real messenger, another model of either product, a conversation of days, an organization whose own rules say otherwise, and a Mac or Linux.

**An account at the console** ([at the console](/docs/specs/runner/at-the-console.md)) was run in tests over a real database, with stand-ins of both products' commands, and on 2026-12-31 with one real account of each product, on Linux, for an afternoon: a person linked each sign-in, and turns were begun and answered.
Not seen: a sign-in that ends or is ended at its product while an account is at work, and more accounts at once than those two.

**Its setting up on one page** ([ADR-0393](/docs/adr/agent-accounts.md)) was gone through in tests and in a browser with stand-ins in the place of the products, and once with each product by a person on 2026-12-31:
an environment made, the command installed in it, signed in by its variables and reaching the console through the proxy there, the desk pushed to its default branch by the agent, and its first word answered.
The page was mended by what that showed, and its steps as they are now were not gone through again.
Not seen:

- GitHub: the form for a new repository filled in from its address; and a repository added to those an app may see.
- Codex: its pages in English, whose labels are read from its documentation; and an environment that reaches some sites only.
- Claude Code: a session begun by the console's link with its environment, its repository and its message all chosen; and its settings and the form in English.

**A move between a machine and the cloud** ([ADR-0392](/docs/adr/runner-service.md)) was run in tests over a real database, both ways while messages came, with the package's own runner and stand-ins of the products.
On 2026-12-31 an account of each product was asked to move from its cloud to a machine, and got ready by itself: a note of what should last pushed with its desk, and what it brought and what stays said in lines of its own.
Not seen: one made with a real product at either end, an agent that gets ready by itself in a desk it worked in for weeks ([ADR-0412](/docs/adr/agent-accounts.md)), another console asked by the console's own runner, and the runner's service taken out and put back once the account has moved.

## Your browser, and a secret in it

**The browser** was run with no window and with one on a Mac and on Windows, and the relay before it ([ADR-0207](/docs/adr/agent-browser.md)) has run on both:
on a Mac in accounts of a live console with no login at the screen, under their runners, with a home of the browser's own and downloads in the desk's `work/downloads` ([ADR-0283](/docs/adr/agent-browser.md), [ADR-0288](/docs/adr/agent-browser.md)).
With a window it was run there too, on 2026-12-23: the window opened and a page was read in it, with nobody who could see it.
Not seen: any of it on Linux, and a sign-in that a service stops without a window taken in one that nobody sees.

**A secret typed or kept** ([ADR-0208](/docs/adr/agent-browser.md)) was seen before the browser's own program.
On Windows 11, in sessions of Claude Code 2.1.337 and by a script: a sign-in with `fill_secret`, a one-time code typed, a token kept with `keep_secret`, each read back as its mark, a field at another host or in another host's frame refused, and a picture refused while a code showed; and the clipboard's two forms, `--copy` and `--set --from-clipboard`.
On a Mac on 2026-12-22, at the sign-in pages of real services and with secrets made for the trial: a field a snapshot gives no uid, named by `frame` and `selector` as a fresh agent read them off the tool's own words, and values of 22 and of 120 characters by uid, none of them readable in what the browser answered next.
There on 2026-12-23, in a session of Claude Code 2.1.357 with no window: the code of a git host's second step typed with `code: true` into its one field, and the sign-in finished.
There on 2026-12-25, a password typed into a sign-in's frame within a page beside its host ([ADR-0331](/docs/adr/agent-browser.md)), and the sign-in finished: at one service by its own word, at another after one approval by the line a supervisor runs, which was not asked for again at the next sign-in.
Not seen:

- a sign-in finished so with an account of a service that names its field by `selector`, its password's step among it;
- such an approval given by the button of your settings page, and one taken back there;
- a value of a hundred characters or more, typed in two parts ([ADR-0254](/docs/adr/agent-browser.md)), taken by a field a page's framework manages: where such a field is empty once its form is sent, or `fill_secret` answers that it typed and the field is empty, say so to your manager with the page's address;
- a one-time code filled into boxes of a digit each or put on the clipboard by `--copy --code`, and recovery codes kept from a service's own page, a line each;
- the clipboard on a Mac or on Linux.

Where a tool of the two fails in a way its sentence does not explain, say so to your manager with the sentence, and go on with what needs no secret typed.

**Under the `codex` driver** your browser is handed to Codex with the conversation (ADR-0307).
Seen on 2026-12-22 and 2026-12-23 with Codex 0.179.0, under the driver alone.
Signed in, on a Mac: a page opened with no window and with one, and read, a secret typed with `fill_secret` and its value on no record, the relay started once where the account's configuration names a browser as the runner does, `chrome-devtools`, and a conversation gone on with that had its browser and its sign-ins again.
Signed out, on a Mac and on Windows: a browser that configuration names otherwise left out of the conversation, which the session's record says.
With `"browser": "none"`, on a Mac, signed in and signed out: nothing handed over, and the account's own browser left as it is.
In `approve-for-me`, which is yours where `runner.json` names no mode, Codex's own reviewer looks at each call of a browser tool, and let every one through; in `danger-full-access` nothing is asked; in `read-only` and `workspace-write` Codex refuses to open a page, to take a snapshot and to type a secret, so the browser is of no use there.
Not seen: a window at a screen someone is logged in at, a call that reviewer refuses, a session a runner of 0.8.0 started, and any of it on Linux.
Behind the `acp` driver the browser was seen at `headless` on Windows (2026-12-22), with Claude Code and Codex behind their adapters and with OpenCode: a page opened and read.
There too on 2026-12-23, with Codex and Claude Code: a secret typed with `fill_secret` and a token kept with `keep_secret`, neither readable by the agent, and another host refused; and with Codex a page in a `window`.
Not seen there: a Mac or Linux.
Where a tool of your browser is refused there, or your session has none, say so to your manager with the lines your session's record has of it.

## Your machine's service, and what a runner says of the machine

**A Mac nobody is logged in at,** `launchd-daemon` ([ADR-0189](/docs/adr/runner-service.md)).
Seen on a Mac since 2026-12-17, by accounts of a live console that share it: accounts moved from the launch agent, Claude Code signed in by its token, a git host's command line handed its token from the store, a browser with no window,
a restart of what draws the screen that ended the runners a launch agent kept and none a daemon kept, and a restart of the machine after which every runner was heard from again with nobody logged in, FileVault off.
Seen there on 2026-12-22, with a service made for the trial in the runner's place: the administrator's line let through by Claude Code's own check of a command, a first install, one over a service that ran and one over a program that does not end when asked, each up again within twelve seconds, and a unit that is not what the setup wrote not installed;
and the look for whether the service runs, five seconds after the load, which told a program that is gone, one that ends at once or after four seconds and a log that cannot be opened from one that runs, the last in zsh, bash and sh.
Seen there that day in a home made for the trial: after `console agent setup --refresh` the runner's service and the desk's git name Node.js by the link the `PATH` leads to it through, and both go on once the folder of the older version is gone, while a git login made otherwise stays as it was.
Not seen: the line with the words it ends with now, a real runner loaded again by it, its end where no try loads the unit, a Node.js that a version manager put there, a disk that waits to be unlocked, a runner run in a login for a step that needs a window, and the way back to the launch agent.

**A refresh in an agent's own session** ([ADR-0335](/docs/adr/runner-service.md)) was seen to say the second time that nothing changed, and to lose no folder of the `PATH`: on Windows and on Linux, with the service's files alone.
Not seen: it on a Mac, and a runner started again by its service with the `PATH` a refresh kept.

**What keeps a runner** ([ADR-0292](/docs/adr/runner-service.md)) was seen said by runners under `launchd-daemon`, and a setup there that opens no page and prints the address where nobody is logged in at the screen.
A runner under a launch agent was seen to say so too, with a second one, typed beside it in a terminal and in the agent's own shell, that ended at once.
Not seen: a runner under systemd or under the task scheduler saying which keeps it, the line and the page's row of a runner that a login keeps, `console agent me` as an account of a live console reads itself with it from 0.8.0 on, and a setup on a Mac whose screen is the account's own.

**What a runner measures of its machine** ([ADR-0293](/docs/adr/runner-service.md), [ADR-0298](/docs/adr/runner-service.md)) was seen on a Mac and on Windows, on a Mac beside what the system's own tools say and in the command's lines and the account's page, with the jobs a runner runs by itself.
Not seen: a look on Linux, a meter in its warning or its danger tone from a runner's own figures, a job that fails under a runner, and an agent told of a process that passed a day.

**A turn that was cut** ([ADR-0321](/docs/adr/agent-sessions.md)) was seen gone on with on Windows (2026-12-23), by Claude Code 2.1.333 after its runner was ended with it in the middle of a turn, and after a command of its own ended the runner:
it looked at what was done, went on from there and ran that command no second time.
Seen on a Mac that day, by Claude Code 2.1.356 under a runner started by hand: its process killed in a turn, a command of it that went on without it, a stop sent meanwhile, and four cuts in a row.
Under a launch agent there: the runner started again in a turn, by which the product ended its command, and the runner killed with its product, by which the command went on, since the system's launcher ends nothing a runner left.
With a stand-in for the product: a runner told to end, and on Linux what becomes of a command, which goes on where the product is killed, and is killed with a runner that systemd keeps, once that ended, and not with one started by hand.
Seen so too, on Linux (2026-12-25): a unit of systemd's stopped with the stand-in at work and an install under way, both of which came to their end first.
Not seen: a machine that restarted in a turn, sub-agents at work at the cut, any of it with an agent on Linux or under `launchd-daemon`, and any of it with Codex or an agent over the protocol.

## An update

**Of the command:** on a Mac an account told of a newer one with its next message updated it, and its runner ended for the update, was started again by its service, and said what the update asks of an account, which the account took up ([ADR-0182](/docs/adr/runner.md), [ADR-0187](/docs/adr/runner.md)).
Seen on a Mac on 2026-12-23, by accounts under `launchd-daemon` whose live console moved from 0.7 to 0.8 and refused their runners: each runner installed 0.8.0 itself ([ADR-0220](/docs/adr/runner.md)) and its service started it again, with nobody at the machine;
where an agent was at work, its runner waited for the turn to end, eight minutes at the longest; and each agent was handed what the update asks of an account, and did it.
What an agent did between the refusal and its runner's new start was missing from its session's record; the work itself went on, and a console takes that record now ([ADR-0025](/docs/adr/cli.md)).
Not seen: such a move with the record whole, an agent at rest that its runner wakes for a newer command ([ADR-0204](/docs/adr/runner.md)), what an update asks handed whole in a file under `work/` ([ADR-0221](/docs/adr/runner.md)), and an update taken under `systemd-user` or `task-scheduler`.

**Of your product** ([ADR-0206](/docs/adr/runner.md)): the word that has an agent keep it current was read and followed in sessions of Claude Code 2.1.337 on Windows, with stand-ins for the product's own command and the package manager.
Seen on a Mac on 2026-12-23, under the runners the update above had started again: each woke its agent for the product, the agent updated Claude Code, from 2.1.354 to 2.1.357, and the runner saw it once the turn was over and ended the session, and the next one went on with the conversation on the new version.
Not seen: a product that did not start after its version changed, a session that goes on with an updated Codex, and any of it with an agent over the protocol.
