# A session's life

A page of [the runner's specification](../runner.md).

- **A session is not idle while sub-agents work in its background** ([ADR-0162](../../adr/agent-sessions.md)).
  What ends a session once no turn is under way, a model or an effort chosen for a product that takes them when it starts, the account's own reset, an update of the command and a `runner.json` that changed, waits for the sub-agents at work in the background of the session too, as many as its driver last said there are ([`background`](the-driver.md)).
  It waits as well for the turn the product starts itself to hand the agent a sub-agent's report: one the driver says began (`turn_started`) until it completes, and for ten seconds (`REPORT_MS`) after the number changed, or a turn completed, the session is not taken for idle.
  An hour at most (`SUBAGENTS_MS`), counted from when the runner first held an ending so, and anew once nothing is left that would end the session; past it the session ends with whoever is still at work.
  A `status` event says once that the runner waits, with what for, how many sub-agents are at work and how long at most, and once that it waited in vain.
  An agent that could not go on keeps its session for a model chosen meanwhile in a turn, as it does under one.
  A supervisor's `stop`, `restart` and `reset` end the session at once whatever is at work, as the runner's own stop does.
  A day's or a week's briefing that would begin a new conversation is handed to the open session where sub-agents are at work, as where a turn is under way, and the conversation goes on.
  A runner that waits so with an update seen goes on handing over what arrives, and stops once nothing but a turn is waited for.
  A console that refuses that runner as too old hears nothing of the session meanwhile; the sub-agents' own commands are the updated command's, and go on.
  A driver that does not say how many sub-agents are in the background has its sessions end as before.
  A command a sub-agent left running, a server say, counts as that sub-agent at work until it ends: it holds each of these endings for the hour, and a day's new conversation for as long as it runs.
- What a runner writes is bounded by the hour ([ADR-0132](../../adr/runner.md)): the events a session takes (60,000), the sessions an account begins (60), the wakes its runner raises (600) and the changes of state the feed is told (20).
  The runner holds back what the console refused as more than the hour takes, and says so once in a line:
  a session's events are kept, within what the runner keeps, and sent again after a minute, then after twice as long each time, a quarter of an hour at most, and at the session's end whatever the hold, where what the console still refuses goes with the session, the runner saying in a line how many events were let go;
  a session that could not be begun is tried again after the cool-down, with what was to be handed over still undelivered.
- There is one main session per account.
  The runner begins one when there is something to deliver and none is open: `POST /api/v1/agents/me/sessions` with what it runs (`product`, `model`, `effort`, `resumed`, `machine`, as the heartbeat spells them), answered `201` with the session, its id in it.
  A session begun while another of the account is open takes that one over: the console ends the older as taken over, as a run takes over a run.
- The conversation is the product's, resumed from the session before where the driver can (`resume`) and `conversation` in `runner.json` is `continuous`.
- A session ends when a supervisor stops, restarts or resets the agent, when the account's own reset is taken ([An account's own reset](an-accounts-own-reset.md)), when the process dies, or when the machine restarts:
  `POST /api/v1/agents/me/sessions/<id>/end` with `{ "how" }` (`stopped`, `restarted`, `reset`, `crashed`, `exited`), answered with the session; one that ended already stays as it ended, `taken_over` among it, which is the console's word.
  The next signal begins the next, or the runner itself where the end cut the agent at work.
- **An agent that was cut at work is brought back by its runner** ([ADR-0321](../../adr/agent-sessions.md)).
  Its machine, its runner or its product went away with a turn under way, or with sub-agents at work in the background of a turn that was over: nothing that was sent says so, and the agent would stand with its work half done until something else woke it.
  The runner writes down that its agent is at work (`atWork` in its state file) before a turn is begun, and takes it away once nothing is at work any more:
  since when, when it last looked, written again with the heartbeats and at each tool call, the session, the numbers of the signals the turn was handed, and the last tool call of the agent's own, its secrets out, as one line of at most 160 characters.
  What stands there when a runner starts is an agent that was cut, by what the runner of before wrote as it ended (a word from outside, an update of the command, a `runner.json` that changed, each where it waited for sub-agents in vain), by the restart of its machine where nothing is written and that started after the runner last looked, or by an end nothing says the reason of.
  A machine that started again since is said beside what the runner wrote, since it may have ended the runner, and every command is gone with it either way.
  A product whose process ends under a turn while its runner goes on is the same: the driver says that the process ended and knows nothing else of why (`exit`, [The driver](the-driver.md)).
  A turn that completed in the seconds its product had to end in is none: the runner looks again once that end is heard.
  A turn that ended by itself, an agent at rest, a sign-in that ran out, a model's refusal, a product that never started, and a desk whose state file says nothing or is of a version before are none: the runner begins nothing for them.
  One runner works at a desk, since a second would take the first's turn for one that was cut: a runner listens on a socket of the machine's own for as long as it runs (`work/runner.sock`, a pipe on Windows), which the system lets go of however its process ends.
  One that finds another there does nothing: started by hand it ends and says which process has the desk, and kept by a service, which would only start it again, it waits until the other is gone.
  - The runner waits until the console answered it and the stream brought what was sent while it was away, which it does for a few seconds and no longer, and hands the agent one message: its own words first, then what reached the agent meanwhile, each under its header, in the order it came:

    ```
    [console k3f9a2 · runner]
    Your turn was cut about 2026-11-10T14:02:30+09:00: the machine started again at 2026-11-10T14:03:05+09:00. You had been at work since 2026-11-10T13:40:10+09:00. Every command and every sub-agent you had running is gone. The runner brings you back.
    The last thing you ran may be what cut it: look whether it has done its work before you run it again.
    > Bash: sudo shutdown -r now
    Look first at what may be half done, a commit, a push, a file, a message you sent, and then go on with what you were doing. Where it was done, nothing is asked of you.
    What the turn had been handed stands above in this conversation and is not said again: #8812, #8813 (console agent signals me --json reads them).
    What reached you meanwhile follows, in the order it came.
    ```

  - Where the machine went on, the words say that a command left running on its own, a server say, may run still, so that it is not started twice.
  - The last call is named because an agent may end its own runner or its own machine by it, with the line that loads the runner again say, and would do so once more; it stands behind `>`, as something to read, and where none is known the line speaks of the last command run.
  - What the turn was handed and the product took is named by its number, forty at the most, where the conversation goes on and the driver vouches for it (`can.holdsTaken`), and is said whole again otherwise; what the product never took is said whole, and so is what it had put in fewer words before the cut (`summed` in the state file), which its conversation holds a summary of.
    A conversation that does not go on is said to hold nothing of the one before.
  - A `stop`, a `restart`, a `reset`, the account's own among them, or an `interrupt` without words that was sent meanwhile is taken first, and the agent is told nothing of the cut: somebody decided what it does since.
    The account's own reset, sent in the turn that was cut, begins the new conversation at once, however often the agent was cut.
    A reset that the turn had begun with was taken then: its words are said again, and the cut is counted as any other.
    A usage limit that stands is waited out, and the words of the cut are said then, alone, since the agent did nothing in between; so is one that is ahead of an agent that was cut a fourth time.
  - **How often is counted**, since what brings the machine or the product down each time would do so for ever: once a few seconds after, the second time in a row after a cool-down of fifteen minutes and the third after one of thirty, kept in the state file, so that another start of the runner does not shorten it.
    The words say which cut in a row it is, and that what the agent does may be why.
    Until then the agent stands as `running` with the reason `was_cut` and `until`, since its runner puts it right and nobody is told; its page and `console agent` say `Waiting`, since when it was cut and until when, as nothing runs.
    Cut a fourth time, the agent stands as `failed` with the reason `cut_again`, its manager is told, and the runner no longer brings it back by itself: what arrives by itself waits out the cool-down, and a supervisor's word is tried at once, at every one of these waits.
    The count ends once nothing is at work any more, the turn over and no sub-agent in the background.
  - The record of the session that was cut says when and by what, from the second in a row on with what the runner does next, and is ended as `crashed` by the runner started after where the one of before had no time to; the record of the next says that the runner brought the agent back, and for what (`cut` in the `data` of both).
    An agent that is brought back stands as `running`, `resumed`, once it says or does something.
- **An agent that cannot go on waits.**
  The driver says that the model refused or that the product failed, and why.
  The runner reports the state and restarts nothing.
  A supervisor's signal (`source: "person"`) is tried at once, in the same conversation.
  What arrives by itself waits out a cool-down, fifteen minutes at first and twice as long after each try that ends the same way, four hours at most, and then goes together as one message.
  A turn that completes ends the waiting.
  The cool-down is not kept across the runner's own end, that of an agent cut more than once alone: a runner started again tries what arrives by itself once.
- **Where something went wrong under a version of the product the driver was not tried with, the record says that the version may be why** ([ADR-0182](../../adr/runner.md)).
  A driver names the versions it was tried with, and a product updates itself every few days and works on: so the account's pages and `console agent` show the version and nothing of whether it was tried.
  Where the driver says the product failed, with `crashed` or `start`, or a session ends as crashed with no word of the product's that explains it, a sign-in that ran out, a model's refusal or a usage limit, and the version is none the driver was tried with, the runner writes one `status` event on that session's record, once in a session, and a line of its own:
  `The product's version may be why: Claude Code 2.1.340 is a version the driver was not tried with (the newest it was tried with is 2.1.329). A newer console command may know it.`, with what the driver had no reading for in that session, three kinds at the most.
  What a driver has no reading for (`unknown`) is in the runner's lines once for a kind in a session, whatever the version; under a version the driver was not tried with it is on the record too, once for a kind, whichever session first met it, since the runner keeps the kinds said, thirty-two at the most:
  `The product wrote a line of the kind "tool_stream", which the driver does not read: something it says may be missed. ...`.
  A product whose version is not known, and a driver that names no version it was tried with, an agent over the protocol say, are said nothing of.
- **A usage limit is waited out, and the runner brings the agent back by itself** ([ADR-0150](../../adr/transcript-and-usage.md)).
  A product whose subscription is used up until a window of it resets refuses every request, of the session and of its sub-agents alike.
  The driver says so (`usage_limit`), with when the limit resets where the product says.
  The account stands as `failed` with that reason and that moment, said to its manager with the window the limit stands in where the product said which ([ADR-0232](../../adr/transcript-and-usage.md)), the transcript says it in a line, and the runner keeps the limit in its state file.
  What arrives by itself meanwhile is kept and not handed to a product that refuses it.
  What the agent was handed and never answered when the limit stopped it is handed over again: a message the product had not taken, which was never delivered, and one it took after the agent last said or did anything, which the record has as delivered:
  the runner writes its number in its state file, and a runner started meanwhile reads the stream from before it and takes its words once more, whatever its kind.
  **What the product took stands in the conversation the agent goes on in, and is named, not said a second time** ([ADR-0166](../../adr/messenger.md)):
  one line ahead of the rest, `[console k3f9a2 · above in this conversation, handed to you before and not said again: #8812, #8813 (console agent signals me reads them)]`, forty numbers at the most and how many more, and the runner's words on the limit say that it stands above.
  What the product never took is said whole.
  A signal is named only in the session whose product took it, and only where the driver vouches that what it said was taken stands in the conversation (`can.holdsTaken`: `claude` and `codex`, and not `acp`, which says a message taken as it hands it over): until a turn completes, the conversation is let go or put in fewer words, or the session ends.
  A session begun after, a runner started meanwhile and a driver that does not vouch say such a signal whole, since nothing says before a session's first message whether its product went on with the conversation; what was taken before the product put the conversation in fewer words is said whole too.
  A picture that came with a signal that is only named is not handed over again.
  A minute after the moment the product named, or after the cool-down where it named none, one that is past or one more than thirty-two days off, which is further than any window lasts and is taken for a number read wrongly, twice as long after each refusal, the runner hands the agent a message of its own, with nothing to deliver too;
  it looks for that moment by the clock at every heartbeat as well, since a timer that counts no time the machine sleeps in rings late:

  ```
  [console k3f9a2 · runner]
  Your product's usage limit stopped you at 2026-11-10T13:02:40+09:00: your turn ended where it was, and so did every sub-agent it had started, since they draw on the one allowance. The limit reset 2026-11-10T15:30:00+09:00, and the runner brings you back by itself. Go on with what you were doing: look at what each sub-agent left before you start it again. What reached you meanwhile follows, in the order it came, what you were handed as the limit was reached and had not read among it.
  ```

  The signals follow under their own headers, or the line says that nothing reached the agent.
  It goes on in the conversation it was stopped in, whatever `conversation` says of a new day, in the open session or in one begun for it.
  A supervisor's signals are tried at once meanwhile, as for any agent that cannot go on, and alone: what else is kept stays kept, and undelivered, so that the console sends it again to a runner started meanwhile.
  The line then says that the limit may still stand and that the rest follows when the runner brings the agent back.
  Each is tried so once: one the product refused, and one the agent had been handed and had not read when the limit stopped it, waits for the reset with the rest, and what arrives afterwards hands it to nobody again.
  A product that ends before it answered the runner's word that it is back, or refused it, is owed that word still, and what the word was handed with and the product did not take is kept with it: the runner hands both over again, at the moment it waits for or after the cool-down where that is past.
  Which of a supervisor's signals were tried ahead is kept by the runner while it runs: one started meanwhile tries each once more; a `restart` or a `reset` starts the agent whatever the limit said.
  The agent stands as `failed` until it says or does something again, and as `running`, `resumed`, from then on: a message handed over is not an agent that is back.
  Neither is a turn that ends meanwhile and that the runner handed nothing for, the one the limit cut or one the product began by itself for what a sub-agent left in its background, which the limit refuses in turn: it says nothing of the allowance, so the limit stands with its moment, what is kept stays kept, and the runner tries when it was going to.
  Only a turn the runner's own try began ends the limit by completing: one that completes after the product said that it took the message with the runner's word (`taken`).
  A turn that ends after that message was handed over and before the product came to it, one under way when a supervisor's word was tried ahead of the reset say, is none the try began, and the limit stands as before the try.
  A refusal that follows no try of the runner's, of a message the product still had on its input, is the same stretch and is said once.
- **Before the limit the agent is told how much of its allowance is used** ([ADR-0150](../../adr/transcript-and-usage.md)).
  A driver says what its product says of each window, whenever it says so.
  Once a window is 80% used, and once it is 90% used, the runner tells the agent, under its own header (a window a driver says is `apart`, a quota kept for another model under Codex, is shown on the account's pages and tells the agent nothing):

  ```
  [console k3f9a2 · runner]
  Your product's allowance is 81% used in its 5-hour window, which resets 2026-11-10T15:30:00+09:00. Everything signed in with it draws on it, each sub-agent you start too. At the limit your turn ends where it is and you answer nobody until the reset; the runner brings you back then by itself, with what reached you meanwhile. Nothing is asked of you now. Plan by it: where someone waits on you, or work would be cut in the middle, say so and leave it where you can pick it up, before then.
  ```

  A window of a part of the allowance, one model's week, is said in a sentence of its own, alone or after the plan's: what it counts, and nothing of what to do, since that limit is the model's and what the agent makes of it is its own to decide.

  ```
  [console k3f9a2 · runner]
  Your product's allowance for one model is 80% used in its weekly fable window, which resets 2026-11-15T10:00:00+09:00. Requests to that model alone are counted on it, beside the plan's own windows. What you do about it is yours to decide.
  ```

  At once, in the open session: read after the tool call under way where a turn is under way, and in a turn of its own where none is, which is the one turn the runner begins for it.
  Sub-agents left at work spend the allowance after the session's own turn ended, and a word kept for the next message may come after the limit.
  What cannot be said, under a usage limit say, is not counted as told, and is said at what the product says next.
  Once for a mark of a window: what was told stands until the moment the window named has come and the product names a later one, or none, or until its share is below 80% again, and a window that passed both marks between two looks is told at the higher alone.
  A moment that is past and named again is the same window still, a clock that runs ahead of the product's say: told of at every look, each telling outside a turn would be a turn that spends the allowance it speaks of.
  A window the product itself calls near its limit, with no share, is told as that.
  The transcript says in a line that the agent was told.
  A window that names no reset is let go once the product has not said it for eight days, a day more than the longest window lasts, so that what a plan counted before it changed does not stand for good.
  The runner keeps what it told in memory alone, and a product that says nothing of its allowance is told nothing of: the marks are the runner's, and neither `runner.json` nor the desk's template names them.
- A supervisor's `stop` ends the session, and nothing is delivered until a `restart` or a `reset`: what arrives meanwhile is kept and delivered then, grouped.
  `restart` begins the next session with the same conversation; `reset` with a new one, the agent told in its first message that it was reset and by whom, under which header why is said, where the reset carried words (`#<number>`), and what to read first, since the conversation holds nothing yet: the board (`console work`), the desk from its `AGENTS.md` on, and the memory its product keeps.
  A conversation the account began itself opens the same way ([ADR-0154](../../adr/agent-sessions.md)), its first message saying that the agent began it, with `console agent reset me`, once its turn was over.
- `set` is applied through the driver at once where the product takes it in a running session.
  Where the product takes its model and its effort when it starts, the open session ends as `restarted` as soon as no turn is under way, and the next, which the next signal begins, goes on with the conversation and runs with them; the heartbeat's `running` says what the session runs with.
  A supervisor who wants them taken at once sends a `restart` after it.
- A `set` is a supervisor's.
  The account itself is given none: what an agent changes of its own model or effort is what its product lets a session change, in the product's own way, and the console adds nothing to it and takes nothing from it.
  Where the product says what the session runs with afterwards, the driver says so and the page shows it (`running`).
- The runner keeps a few things between its own restarts, in `work/runner-state.json` under the desk:
  the number of the last signal delivered, the conversation to go on with, the driver that conversation was begun under, the usage limit the agent is not back from, since when and until when, with the numbers of the signals it keeps for the agent that the record has as delivered,
  the kinds of the product's output the driver had no reading for that a record says already (`unknown`) and the version of the console the agent was told a newer command exists for (`newer`, both [ADR-0182](../../adr/runner.md)),
  the version of the package up to which the agent was told what an update asks of an account (`version`, [ADR-0187](../../adr/runner.md)), the version the product last started as,
  when the agent was last told to keep it current and under which version of the command (`product`, [ADR-0206](../../adr/runner.md)), when the agent was last told how it writes at a team's chat (`chat`,
  [ADR-0248](../../adr/messenger.md)), the account's processes that last and that the agent was told of, each by its number and when it started, the latest 64 (`lasting`,
  [ADR-0293](../../adr/runner-service.md)), what the agent is at work with (`atWork`) and what it was cut from and is not done with since, with how many times in a row and until when the runner waits (`cut`, both [ADR-0321](../../adr/agent-sessions.md)), and when the conversation began (`began`, [ADR-0166](../../adr/messenger.md)):
  at a reset, a supervisor's or the account's own, with a new day or week where `runner.json` says so, in a session that goes on with no conversation, where the driver says its product began one in place of the one it was asked to go on with (`conversation` with `anew`), and when the driver says the product put it in fewer words (`compacted`), which is heard as a session ends too.
  Where wakes from a wake source wait to be handed over as a conversation begins, they are handed over in it, and the moment is a minute before the oldest of them was raised, which is more than a wake is behind its message;
  so it is for what a session was handed already when its driver says the conversation is a new one, and for what the product was handed and had not taken when it put the conversation in fewer words.
  A wake source counts nothing from before that moment as brought to the agent ([Wake sources](wake-sources.md)); a file written before says none, and everything counts.
  Beside it, a file for each wake source, `work/runner-kept-<source>.json`, holds what the source keeps (`WakeHost.kept`): read when the source starts, written when it changed and as the runner ends, the ids and the moments of what it brought and never a word, read as data and bounded:
  two thousand names at the most, each with what stands under it within two hundred characters, anything else left out, and each held by the source to its own shape when it starts, a moment of the messenger's or `woke` or `said`, so that nothing a file says is compared as a moment that is none.
  Both files are written beside themselves and then given their names, so that a write cut short leaves the file there was; where one cannot be written the runner says so once in a line of its own, and goes on with what it holds.
  A moment the conversation is said to have begun at that is ahead of the machine's clock is taken as now, and kept so.
  A conversation is a product's own: where `runner.json` names another driver since, the conversation kept is let go and a new one begins, which the runner says in a line, since a product asked to go on with another's conversation fails at every turn.
  Without the file it goes on from what the console answers its first heartbeat.
- **The runner takes an update of its command by itself** ([ADR-0101](../../adr/runner.md)).
  At every heartbeat it reads the version of the package it runs from, as the package's manifest on the machine says it now.
  Another version than its own, seen twice, a heartbeat's interval apart, is an update; a manifest that does not read says nothing, and two looks a moment apart, as when the agent's state changes, are one.
  From then on nothing more is handed to the product, the turn under way ends in its own time, the open session ends as `restarted`, with a status that says why, and the runner ends with exit code `0`.
  A supervisor's `interrupt` still stops the turn under way meanwhile; its words are not handed over, and reach the runner started after, as everything sent meanwhile does.
  The service starts it again, as after any end, on the new command; the next signal begins a session that goes on with the conversation, and what was sent meanwhile is sent again from the console's record.
  A runner started by hand ends the same way, says so, and is started again by hand.
  The runner starts no process in its own place.
  How the versions go together, and what moves each in a deployment, is [versions.md](../versions.md).
- **Where it knows how, the runner installs a newer command itself** ([ADR-0220](../../adr/runner.md)).
  Where the console's answers name a version of three numbers newer than its own, refused as too old or not, at work or at rest, the runner installs it with the package manager that installed its command, for the machine or in a project (`npm install -g @skillcdn/console@0.6.7`,
  `pnpm add -g`, `yarn global add`, `bun add -g`, or the project's own form, in the directory the package is installed in), with no shell, and on Windows through the system's interpreter, told to look for the manager nowhere but where programs are.
  It says so on its output (`the console runs 0.6.7, and this runner runs from 0.6.6: the runner installs 0.6.7 itself, the way its command was installed`), signals and heartbeats go on meanwhile, nothing of what the manager prints is kept, and an agent at rest is not woken for it.
  Where the install ended well and the package it runs from is that version now, the runner takes the update as above; where it failed, did not end within ten minutes, or left the package as it was, the runner says why on its output (`the runner could not install 0.6.7 of its command: npm ended in 243`), and the agent is told as below, with why.
  A version it could not install is tried again after a day, or at once where the console names another; a runner started again tries once more.
  A command run from a checkout or fetched for the moment, or whose install is not known, installs nothing itself.
- A runner the console refuses as too old (`client.outdated`) that does not install the console's version itself, or could not, says so on its own output, with the command that installs the console's version the way this command was installed, and, once, to its agent in the open session, with that command, and with `The runner could not install it itself: npm ended in 243.` where it tried:
  the agent installs it, and the runner takes the update as above.
  That message is a turn of the agent's as any other is, so the update is taken when the agent is done with it and never while the install runs.
  The command names the console's version where the console said one that is a version, and `latest` otherwise.
  Where the agent cannot, it tells whom it reports to.
  The runner keeps trying meanwhile.
- **A runner tells its agent of a newer command, once for a version of the console** ([ADR-0182](../../adr/runner.md)).
  Every answer of the console says its version; where that is newer than the command the runner runs from and the console still takes this one, the runner tells its agent so, under the runner's header:
  `A newer command exists: the console runs 0.6.4, and this runner runs from 0.6.3. Nothing is refused meanwhile. Update it once what you are at allows: npm install -g @skillcdn/console@0.6.4`, then that the runner sees the update and is started again with it by itself, and whom to tell where the agent cannot.
  It is said only where the runner does not install that version itself, or could not, as above ([ADR-0220](../../adr/runner.md)), and where it could not the runner's version is followed by why:
  `and this runner runs from 0.6.3 and could not install it itself: npm ended in 243.` An agent at work is told with the next message it is handed, ahead of the signals, and nothing is said into its turn.
  An agent at rest is woken for it ([ADR-0204](../../adr/runner.md)):
  the runner hands it the word as a message of its own, which says `and you were woken for this alone` in the place of `once what you are at allows`, begins a turn as any message does, and leaves a line on the session's record that the runner woke the agent and for which version; no signal is raised at the console for it.
  An agent rests where no turn is under way and nothing goes on in its session, nothing that wakes waits to be handed to it, no supervisor stopped it, no usage limit and no cool-down holds it, and the runner is about to end its session for nothing; the runner looks with every heartbeat.
  A wake whose session could not be begun at the console is tried again once the cool-down is over.
  One that a usage limit holds is told with the word that it is back, and one whose product does not start with the next message it is handed.
  The version told of is kept with the runner's state once the product took the message that said it, so that a runner started again, or an agent that could not update, is told nothing twice;
  a message the product never took, one it did not start with or a usage limit refused, leaves the word owed, and the next message carries it, the word that the agent is back among them; a console that moves on to a newer version is said once more, and one that goes back, or two of one deployment that answer in turn, nothing again.
  Nothing is said while the package on the machine is another version already, which the runner ends for by itself, nor by a runner whose own version is not known.
- **After an update the runner tells its agent what the update asks of an account** ([ADR-0187](../../adr/runner.md)).
  A changeset says what an agent account set up before a version does itself for it, a sentence of its desk, a scope of its messenger app, a key of `runner.json`, a secret, something installed on its machine, in a paragraph or a list item that begins `Agent accounts:`, and the package carries its changelog.
  A runner started from a state file that names an older version than its own, or none, as a runner of before wrote it, reads the changelog once:
  the marked items of every version after the one kept and up to its own, the oldest version first, each whole ([ADR-0221](../../adr/runner.md)).
  The next message the agent is handed carries them ahead of the signals, under the runner's header:

  ```
  The command this runner runs from was updated, from 0.6.5 to 0.6.6. What an agent account set up before does itself for that, as the package's changelog says under each version, its words behind ">":

  0.6.6
  > Add the scope `reactions:write` to your messenger app, and install the app again.

  Do each once what you are at allows, and say to whom you report to what you cannot do.
  ```

  No turn is begun for it alone; after an update the agent is told to keep its product current, as below, and that message carries it, so an agent at rest reads what the update asks once the runner is started again.
  Every line of an item stands behind `>`, as what someone else wrote does, so that no line of a changelog reads as a header.
  The version is kept with the runner's state once the product took the message, so that it is said once, and again with the next message where the product ended before it took it or a usage limit refused it; where the changelog asks nothing of an account the version is kept at once and nothing is said.
  An account set up with the version, which has no state file, is told nothing, and its version is kept from its first start; a desk taken to another machine, or one whose state file is gone or cannot be read, reads as such an account, since the file is the runner's own and not in the desk's repository:
  what the versions between ask of it is read in the changelog by whoever moves it; a version kept is never lowered, so a command that went back and came on again says nothing twice.
  Every path to a newer command comes to this:
  a package updated by anyone, the runner itself among them ([ADR-0220](../../adr/runner.md)),
  the runner started again by its service or by itself on seeing it, several releases skipped, or a second update before the first was told, which is said once, from the version kept to the one the runner runs from.
  The changelog is read as data: its first two million characters, a version only in a heading at the margin that reads as one and an entry only in a list item there, where nothing a changeset holds can stand.
  A paragraph is taken to the next empty line, a block of code within it to its end, and, where it ends on a colon, with the lists and the blocks of code under it; a list item with what is nested under it; nothing within a block of code is a mark.
  Of an item, what is to be done is said first, and what explains it after, behind `> Why:` ([ADR-0205](../../adr/runner.md)): the paragraph directly after a marked one that begins `Why:`, or under a marked list item such a paragraph and what follows it.
  **Nothing is cut and nothing left out** ([ADR-0221](../../adr/runner.md)): where all of it, as said above, comes to no more than a wake carries (8,000 characters), the message says it;
  where it comes to more, the runner writes it, the same words, to `work/update-<from>-to-<to>.md` under the desk (`before` where no version was kept), which the desk's repository and the autosave leave out, and the message says in its place:
  `The command this runner runs from was updated, from 0.6.0 to 0.6.6.
  What that asks of an agent account set up before comes to more than a message carries: 14 items of the package's changelog, 6 of 0.6.5 and 8 of 0.6.6, which the runner wrote whole to work/update-0.6.0-to-0.6.6.md.
  Read that file whole before anything else; then do each once what you are at allows, and say to whom you report to what you cannot do.`
  Where the file cannot be written the message says all of it, and the runner's line says why.
  The file stays; a runner that owes the same update writes it again.
  Where the changelog is longer than is read and what was read does not reach the version kept, the last line says so and where the rest is read.
  A changelog that cannot be read is said to the agent all the same, in the place of the items:
  `The command this runner runs from was updated, from 0.6.5 to 0.6.6.
  This runner could not read the package's changelog, at <path>, to say what that asks of an agent account set up before: read every paragraph and list item that begins "Agent accounts:" under the versions after 0.6.5 up to 0.6.6, there or at https://github.com/skillcdn/console/blob/main/packages/console/CHANGELOG.md.
  Do each once what you are at allows, and say to whom you report to what you cannot do.`, told once as the items are.
  The record says each in a `status` line once the product took it: `The runner told the agent what the update of its command from 0.6.0 to 0.6.6 asks of an agent account, as the package's changelog says it, in work/update-0.6.0-to-0.6.6.md, which it wrote for it.`, or that it told the agent where to read it.
  A runner told of no changelog (`RunnerOptions.changelog`), or whose own version is not known, says nothing and keeps no version.
  The word of a newer command, before the update, says nothing of what it asks: that is said whole after it.
- **The runner knows when its product's sign-in ends, and tells its agent ahead** ([ADR-0261](../../adr/runner.md)).
  The end is the day of the secret the product is handed as its sign-in, that day's start in UTC, where `runner.json` maps the variable the product reads a token from to a secret the account's store holds; else what the product says of itself, where its driver can ask (`claude`); else nothing is known, and nothing is said.
  A product that renews its sign-in by itself (`codex`) is not asked.
  The runner looks when it starts, every six hours, when the account's store changed, and once the turn that carried its word is over; an end that does not read is not known until a look reads one.
  The word is the runner's own, under its header, 7, 3 and 1 days before an end the product reports and 14, 7, 3 and 1 days before a secret's day, each lead once for a period of a sign-in:
  `Your product's sign-in ends: Claude Code is signed in until <moment>, in 2 days, by the product's own word. Renew it before then, with the longest-lived sign-in the product offers: <what the driver names>. Do what of it you can yourself, and ask whom you report to only for the step a person must take.`,
  then how the new sign-in is kept so that the runner sees it and how often this is said, 1,200 characters at the most.
  An agent at rest is woken for it, a turn the record says the runner began (the fact `woken: "sign_in"`, with `until`); an agent at work reads it with the next message it is handed, ahead of the signals, and one message carries it with the other words of the runner's that are owed.
  An end read a day or more after the one kept begins a period anew, with the lead it begins inside taken as said: a sign-in that was renewed, or one whose end moves on as the product is used, is not announced.
  A runner whose state keeps no end tells an account that is inside a lead at once.
  An end that passed owes no word: the product's failure says it, as `sign_in`.
  The heartbeat says the end (`signIn`), and the console tells whom the account reports to when three days are left.
  A sign-in secret that carries no day is said once for a value, with a message and waking nobody, with how the day is set without the value being typed again: `console secret <name> | console secret <name> --set --expires <day>`.
  A session that is open when that secret is set again ends once nothing goes on in it, and the next one starts with the new value, in the same conversation.
  Between its restarts the runner keeps `signIn` in `work/runner-state.json`: the end the leads are counted for, the smallest lead said for it, and when the secret was set that was said to carry no day.
- **The runner measures its machine, and tells its agent of a process that passed a day** ([ADR-0293](../../adr/runner-service.md)).
  Every five minutes, the first time about a minute after it starts, by the heartbeat's timer and waited for by no turn, the runner looks at what its OS account holds and at what the whole machine uses, and says what it found with the heartbeats after, as `load`.
  On a Mac and on Linux the account's processes are read from the system's own listing, `ps -U <uid> -o pid=,ppid=,rss=,etime=,time=,comm=` (`/bin/ps` on a Mac), and the machine's memory from `/usr/bin/vm_stat` and `/usr/sbin/sysctl -n vm.swapusage` on a Mac, where free to use is the free pages, the pages that hold files and the purgeable ones,
  which the system gives up without swapping ([ADR-0298](../../adr/runner-service.md)), or the free, the inactive and the speculative pages where the listing names no file-backed pages, and from `/proc/meminfo` on Linux, where it is `MemAvailable`;
  the cores, the load and the memory there is are the runtime's.
  The work of all the cores is read from the times the runtime keeps for each core, what it spent at work against what it spent idle between two looks, with no program run; it is `null` on the first look and where the times do not read.
  Each program is run with no shell, with `LC_ALL=C`, within five seconds and a megabyte, and what it prints is read as text someone else wrote, 5,000 lines at the most, a line that does not read let go.
  On Windows nothing is run: the system's listing of one account's processes takes the better part of a minute there, so the account's figures are `null`, with the load and the swap, and the cores and the memory are the runtime's.
  A look that fails says nothing but a line of the runner's log, and one whose figures are outside what the console takes is not said on, since a heartbeat is refused whole.
  The work done is the processor time the account's processes used between two looks, so the first look says none.
  A process lasts where it has run for more than a day, holds 64 MiB or more, is not the runner nor anything its tree started, and is not a program under `/System/`, `/usr/libexec/`, `/usr/sbin/`, `/sbin/` or `/Library/Apple/`.
  Its name is the last part of its program's path, printable ASCII, anything else a `?`.
  The agent is told once for a process, with the next message the runner hands it and under the runner's header, and nobody is woken for it:
  `A process of your OS account has run for more than a day outside your session: node (400 MB, 17 days). End it where you no longer use it; console agent me says what your account holds on this machine.`, or of several, the five largest named and how many more.
  The runner ends nothing.
  A process is the one told where its number is the same and its start within two minutes; it counts as told once the product took the message, and the latest 64 are kept with the runner's state, so that a runner started again says none twice.
- **The runner tells its agent to keep its product current, after every update of the command and once a week** ([ADR-0206](../../adr/runner.md)).
  The agent updates its own product, by the way it was installed, which the runner does not know; the runner says when, under its header:
  `Keep your product current: this runner last saw Claude Code start as 2.1.330.
  Look whether a newer version of it is out, by the way it was installed on this machine, and update it once what you are at allows.
  The runner sees the new version once a turn is over, ends this session and begins the next one with it, in the same conversation.
  Where it is the newest already there is nothing to do, and where you cannot update it, say so to whom you report to.
  Your runner says this after every update of the console command and once a week.`
  Where no start was noted yet it says what the product said it is when the runner started, and where no version is known, that.
  Whom the agent reports to hears once a version that it cannot update the product:
  where the agent took a word that asked so of the version named, the runner's state keeps that version, and a word of it after says `Where it is the newest already, or where you cannot update it, there is nothing to do: whom you report to was to hear that you cannot when you were told of this version before.` in the place of that sentence;
  a word of another version asks again, and so does one that names none.
  It is owed where the runner's state says the agent was last told under another version of the command than the runner's own, where a week went by since (`PRODUCT_EVERY_MS`), and where the state holds nothing of it, as a runner of before wrote it; an account set up now, which has no state file, is told in a week.
  It is told, and kept so, once the product took the message that said it, as the word of a newer command is.
  An agent at work is told with the next message it is handed, ahead of the signals.
  An agent at rest is woken for it as for a newer command ([ADR-0204](../../adr/runner.md)):
  a message of the runner's own, which says `and you were woken for this alone` and `where one is` in the place of `once what you are at allows`, and a line on the session's record, `The runner woke the agent to keep its product current: Claude Code last started as 2.1.330.` One message carries it with the word of a newer command and with what an update asks of the account, where they are owed.
  When the turn that carried it is over, the runner asks the product for its version once, as at its start:
  where that is another than the session runs as, the record says `The product was updated, from Claude Code 2.1.330 to 2.1.337: this session ends once nothing goes on in it, and the next one starts with the new version, in the same conversation.`, the session ends as `restarted` between two turns, and the next one goes on with the conversation; the same version, or none read, changes nothing.
  The version a product starts as is kept with the runner's state from each session's start.
  **Where the product does not start and is another version than the one that last started**, the driver saying `start` or `crashed`, or the session ending as crashed, before the product ever said that it runs, the runner asks for its version and writes one `status` event on that session's record, once in a session:
  `The product did not start, and its version changed since it last did: Claude Code last started as 2.1.330 and is 2.1.337 now. Going back to 2.1.330 is a way to have the agent at work again.` Nothing is said where it is the version that last started, where none was ever noted, or where the product started and failed later.
  The runner installs nothing, and tells nobody but its agent and the record.
- **The runner says how the account writes at a team's chat, once in a conversation** ([ADR-0248](../../adr/messenger.md)).
  Ahead of the first wake from a messenger it hands over in a conversation of the agent's, whichever wake source raised it and whether or not it asks anything now, the runner says under its own header one line that names no messenger (`AT_A_CHAT`, 702 characters, held to 720 by a test):

  ```
  [console k3f9a2 · runner]
  At a team's chat, said once in a conversation: write for whoever looks in later. A piece of work or a turn of it is a post of its own, and the talk on it goes in that post's thread; another topic gets a post of its own; a direct conversation is answered in itself, not in a thread. Leave a reaction where it says enough. A message is as long as its matter needs, not padded, and links what the board or a page holds. Show work that has a look: its pictures go with the post, several where they help. Name only whoever is needed now: a name calls at once. Yours to judge, after a supervisor's word and your organization's rules: references/at-a-teams-chat.md of the skill running-an-agent says the rest.
  ```

  It keeps the moment once the message was handed over (`chat`), and says the line again only where the conversation began after that moment, as a wake source counts what it brought: after a reset, with a new day or week where `runner.json` says so, and where the product put the conversation in fewer words.
  A session that hears nothing from a messenger reads none of it, a runner started after says nothing twice, no turn is begun for it, and an account set up before is told with its next wake from a messenger.
  The page the line names is `references/at-a-teams-chat.md` of the skill `running-an-agent`.
- Nobody is at the terminal: what the product's policy does not allow is denied and recorded, and the tool by which the product would ask a person at its terminal is taken away.
