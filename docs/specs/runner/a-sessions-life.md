# A session's life

A page of [the runner's specification](../runner.md).

- What a runner writes is bounded by the hour ([ADR-0132](../../adr/runner.md)): the events a session takes (60,000), the sessions an account begins (60), the wakes its runner raises (600) and the changes of state the feed is told (20).
  The runner holds back what the console refused as more than the hour takes, and says so once in a line:
  a session's events are kept, within what the runner keeps, and sent again after a minute, then after twice as long each time, a quarter of an hour at most, and at the session's end whatever the hold, where what the console still refuses goes with the session, the runner saying in a line how many events were let go;
  a session that could not be begun is tried again after the cool-down, with what was to be handed over still undelivered.
- There is one main session per account.
  The runner begins one when there is something to deliver and none is open: `POST /api/v1/agents/me/sessions` with what it runs (`product`, `model`, `effort`, `resumed`, `machine`, as the heartbeat spells them), answered `201` with the session, its id in it.
  A session begun while another of the account is open takes that one over: the console ends the older as taken over, as a run takes over a run.
- The conversation is the product's, resumed from the session before where the driver can (`resume`) and `conversation` in the account's settings is `continuous`.
- A session ends when a supervisor stops, restarts or resets the agent, when the account's own reset is taken ([An account's own reset](an-accounts-own-reset.md)), when the process dies, or when the machine restarts:
  `POST /api/v1/agents/me/sessions/<id>/end` with `{ "how" }` (`stopped`, `restarted`, `reset`, `crashed`, `exited`), answered with the session; one that ended already stays as it ended, `taken_over` among it, which is the console's word.
  The next signal begins the next, or the runner itself where the end cut the agent at work.
- **An agent that was cut at work is brought back by its runner** ([ADR-0321](../../adr/agent-sessions.md)).
  Its machine, its runner or its product went away with a turn under way, or with sub-agents at work in the background of a turn that was over: nothing that was sent says so, and the agent would stand with its work half done until something else woke it.
  The runner writes down that its agent is at work (`atWork` in its state file) before a turn is begun, and takes it away once nothing is at work any more:
  since when, when it last looked, written again with the heartbeats and at each tool call, the session, the numbers of the signals the turn was handed, and the last tool call of the agent's own, its secrets out, as one line of at most 160 characters.
  What stands there when a runner starts is an agent that was cut, by what the runner of before wrote as it ended (a word from outside, an update of the command, a `runner.json` or settings that changed, each where it waited for sub-agents in vain), by the restart of its machine where nothing is written and that started after the runner last looked, or by an end nothing says the reason of.
  A machine that started again since is said beside what the runner wrote, since it may have ended the runner, and every command is gone with it either way.
  A product whose process ends under a turn while its runner goes on is the same: the driver says that the process ended and knows nothing else of why (`exit`, [The driver](the-driver.md)).
  A turn that completed in the seconds its product had to end in is none: the runner looks again once that end is heard.
  A turn that ended by itself, an agent at rest, a sign-in that ran out, a model's refusal, a product that never started, and a desk whose state file says nothing or is of a version before are none: the runner begins nothing for them.
  One runner works at a desk, since a second would take the first's turn for one that was cut: a runner listens on a socket of the machine's own for as long as it runs, which the system lets go of however its process ends.
  On Windows that is a pipe, one for a desk; elsewhere it is a file, `work/runner-<eight hex digits>.sock`, under a name no other runner has, and a runner looks for the others once it listens itself:
  so one alone goes on of those that start at once, over the file a power cut left too, and a file nobody answers at is removed.
  Every OS account that may enter the desk's folder may ask at it, root's and a container's among them, and is told the runner's process number and nothing else.
  One that finds another there does nothing: kept by a service of the command's, which would only start it again, or where nothing says what keeps it, it waits until the other is gone;
  started by hand, or by a keeper the command does not know, it ends with `1` and says which process has the desk ([The service](the-service.md) says how such a keeper is set).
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

  - Only of a machine that started again do the words say that every command is gone.
    Where it went on, a command outlives its product, and its runner as well, under the system's first process; of the services only systemd ends whatever its unit started, killed with no word before once the runner ended ([The service](the-service.md)):
    the words say that it may still run or may have ended, and to look for it before it is run again, and the runner ends none of it.
  - The last call is named because an agent may end its own runner or its own machine by it, with the line that loads the runner again say, and would do so once more; it stands behind `>`, as something to read, and where none is known the line speaks of the last command run.
  - What the turn was handed and the product took is named by its number, those in a row as a range (`#8812-#8830`), forty ranges at the most and how many more, where the conversation goes on and the driver vouches for it (`can.holdsTaken`), and is said whole again otherwise;
    what the product never took is said whole, and so is what it had put in fewer words before the cut (`summed` in the state file), which its conversation holds a summary of.
    A conversation that does not go on is said to hold nothing of the one before.
  - The agent is told of a cut until it read the word of it: again where the message with it was refused, or where its runner ended before the product took it, and no more once a turn that began with it ended well, whatever is refused of what came after.
  - A `stop`, a `restart`, a `reset`, the account's own among them, or an `interrupt` without words that was sent meanwhile is taken first, and the agent is told nothing of the cut: somebody decided what it does since.
    The few seconds the runner gives the stream count from when it listens, or from when a console that was away answers, and all the stream brought in them is taken before the agent is brought back, however late a busy machine comes to it.
    What the product never took is no part of what is let go: the agent reads it with whatever comes next, after a `stop` once it is restarted.
    The account's own reset, sent in the turn that was cut, begins the new conversation at once, however often the agent was cut.
    A reset that the turn had begun with was taken then: its words are said again, and the cut is counted as any other.
    A usage limit that stands is waited out, and the words of the cut are said then, alone, since the agent did nothing in between; so is one that is ahead of an agent that was cut a fourth time.
  - **How often is counted**, since what brings the machine or the product down each time would do so for ever: once a few seconds after, the second time in a row after a cool-down of fifteen minutes and the third after one of thirty, kept in the state file, so that another start of the runner does not shorten it.
    The words say which cut in a row it is, and that what the agent does may be why.
    Until then the agent stands as `running` with the reason `was_cut` and `until`, since its runner puts it right; whoever it reports to is told so, and its page and `console agent` say `Interrupted`, since when it was cut and until when, as nothing runs.
    Cut a fourth time, the agent stands as `failed` with the reason `cut_again`, its manager is told, and the runner no longer brings it back by itself: what arrives by itself waits out the cool-down, and a supervisor's word is tried at once, at every one of these waits.
    The count ends once nothing is at work any more, the turn over and no sub-agent in the background.
  - The record of the session that was cut says when and by what, from the second in a row on with what the runner does next, and is ended as `crashed` by the runner started after where the one of before had no time to; the record of the next says that the runner brought the agent back, and for what (`cut` in the `data` of both).
    An agent that is brought back stands as `running`, `resumed`, once it says or does something.
- A supervisor's `stop` ends the session, and nothing is delivered until a `restart` or a `reset`: what arrives meanwhile is kept and delivered then, grouped.
  `restart` begins the next session with the same conversation; `reset` with a new one, the agent told in its first message that it was reset and by whom, under which header why is said, where the reset carried words (`#<number>`), and what to read first, since the conversation holds nothing yet: the board (`console work`), the desk from its `AGENTS.md` on, and the memory its product keeps.
  A conversation the account began itself opens the same way ([ADR-0154](../../adr/agent-sessions.md)), its first message saying that the agent began it, with `console agent reset me`, once its turn was over.
- `set` is applied through the driver at once where the product takes it in a running session.
  Where the product takes its model and its effort when it starts, the open session ends as `restarted` as soon as no turn is under way, and the next, which the next signal begins, goes on with the conversation and runs with them; the heartbeat's `running` says what the session runs with.
  A supervisor who wants them taken at once sends a `restart` after it.
- A `set` is a supervisor's.
  The account itself is given none: what an agent changes of its own model or effort is what its product lets a session change, in the product's own way, and the console adds nothing to it and takes nothing from it.
  Where the product says what the session runs with afterwards, the driver says so and the page shows it (`running`).
- Nobody is at the terminal: what the product's policy does not allow is denied and recorded, and the tool by which the product would ask a person at its terminal is taken away.

## Sub-agents at work in the background

- **A session is not idle while sub-agents work in its background** ([ADR-0162](../../adr/agent-sessions.md)).
  What ends a session once no turn is under way, a model or an effort chosen for a product that takes them when it starts, the account's own reset, an update of the command and a `runner.json` or settings that changed, waits for the sub-agents at work in the background of the session too, as many as its driver last said there are ([`background`](the-driver.md)).
  It waits as well for the turn the product starts itself to hand the agent a sub-agent's report: one the driver says began (`turn_started`) until it completes, and for ten seconds (`REPORT_MS`) after the number changed, or a turn completed, the session is not taken for idle.
  An hour at most (`SUBAGENTS_MS`), counted from when the runner first held an ending so, and anew once nothing is left that would end the session; past it the session ends with whoever is still at work.
  A `status` event says once that the runner waits, with what for, how many sub-agents are at work and how long at most, and once that it waited in vain.
  An agent that could not go on keeps its session for a model chosen meanwhile in a turn, as it does under one.
  A supervisor's `stop`, `restart` and `reset` end the session at once whatever is at work, as the runner's own stop does.
  A day's or a week's briefing that would begin a new conversation is handed to the open session where sub-agents are at work, as where a turn is under way, and the conversation goes on.
  A runner that waits so with an update seen goes on handing over what arrives, and stops once nothing but a turn is waited for.
  A console that refuses that runner as too old takes the record of the session meanwhile, and nothing else of the runner ([updates.md](updates.md)); the sub-agents' own commands are the updated command's, and go on.
  A driver that does not say how many sub-agents are in the background has its sessions end as before.
  A command a sub-agent left running, a server say, counts as that sub-agent at work until it ends: it holds each of these endings for the hour, and a day's new conversation for as long as it runs.

## An agent that cannot go on, and its cool-down

- **An agent that cannot go on waits.**
  The driver says that the model refused or that the product failed, and why.
  The runner reports the state and restarts nothing.
  A supervisor's signal (`source: "person"`) is tried at once, in the same conversation, and so is a wake the account raised itself, but [under a usage limit](a-usage-limit.md).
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

## What the runner keeps between its restarts

- The runner keeps a few things between its own restarts, in `work/runner-state.json` under the desk:
  the number of the last signal delivered, the conversation to go on with, the driver that conversation was begun under, the usage limit the agent is not back from, since when and until when, with the numbers of the signals it keeps for the agent that the record has as delivered (`kept`)
  the signals after that number that are done with while one before them waits (`done` in `told`), so that a runner started after acts on none of them again,
  and, under a desk away, how each signal stands that the agent was told already (`unanswered` and `before` in `told`) and the turns that are not known to be over (`turns`), all as ranges of their numbers ([ADR-0384](../../adr/agent-sessions.md)), and read as single numbers too,
  the kinds of the product's output the driver had no reading for that a record says already (`unknown`) and the version of the console the agent was told a newer command exists for (`newer`, both [ADR-0182](../../adr/runner.md)),
  the version of the package up to which the agent was told what an update asks of an account (`version`, [ADR-0187](../../adr/runner.md)), the version the product last started as,
  when the agent was last told to keep it current and under which version of the command (`product`, [ADR-0206](../../adr/runner.md)), when the agent was last told how it writes at a team's chat (`chat`,
  [ADR-0248](../../adr/messenger.md)) and how it takes people outside its organization (`outside`, [ADR-0373](../../adr/agent-conduct.md)), the account's processes that last and that the agent was told of, each by its number and when it started, the latest 64 (`lasting`,
  [ADR-0293](../../adr/runner-service.md)), what the agent is at work with (`atWork`) and what it was cut from and is not done with since, with how many times in a row and until when the runner waits (`cut`, both [ADR-0321](../../adr/agent-sessions.md)),
  the signals of which it is not known whether the product took them and that the agent was not told of yet, as ranges of their numbers (`unsure`), with how many more are counted and named no more (`unsureMore`, both [ADR-0384](../../adr/agent-sessions.md)),
  whether the conversation was let go and the product named none since (`fresh`), the model the conversation was begun with where its driver said one (`begunWith`, both [ADR-0382](../../adr/agent-sessions.md)),
  the environment at the product it began in (`begunIn`, [ADR-0409](../../adr/agent-accounts.md)), whether no turn is known to have begun in it (`unbegun`), and when the conversation began (`began`, [ADR-0166](../../adr/messenger.md)):
  at a reset, a supervisor's or the account's own, with a new day or week where the account's settings say so, in a session that goes on with no conversation, where the driver says its product began one in place of the one it was asked to go on with (`conversation` with `anew`), and when the driver says the product put it in fewer words (`compacted`), which is heard as a session ends too.
  Where wakes from a wake source wait to be handed over as a conversation begins, they are handed over in it, and the moment is a minute before the oldest of them was raised, which is more than a wake is behind its message;
  so it is for what a session was handed already when its driver says the conversation is a new one, and for what the product was handed and had not taken when it put the conversation in fewer words.
  A wake source counts nothing from before that moment as brought to the agent ([Wake sources](wake-sources.md)); a file written before says none, and everything counts.
  Beside it, a file for each wake source, `work/runner-kept-<source>.json`, holds what the source keeps (`WakeHost.kept`): read when the source starts, written when it changed and as the runner ends, the ids and the moments of what it brought and never a word, read as data and bounded:
  two thousand names at the most, each with what stands under it within two hundred characters, anything else left out, and each held by the source to its own shape when it starts, a moment of the messenger's or `woke` or `said`, so that nothing a file says is compared as a moment that is none.
  Both files are written beside themselves and then given their names, so that a write cut short leaves the file there was; where one cannot be written the runner says so once in a line of its own, and goes on with what it holds.
  A moment the conversation is said to have begun at that is ahead of the machine's clock is taken as now, and kept so.
  A conversation is a product's own: where the account's settings name another driver since, the conversation kept is let go and a new one begins, which the runner says in a line, since a product asked to go on with another's conversation fails at every turn.
  Without the file it goes on from what the console answers its first heartbeat.
