# ADR-0295: A runner runs the jobs its desk names by itself, with no turn, and wakes its agent only where one fails or writes

- Status: Accepted; where the account's page shows the jobs is amended by [ADR-0298](0298-an-accounts-page-says-what-its-machine-uses-in-two-parts-the-whole-machine-and-the-accounts-share-and-a-runner-measures-the-work-of-all-the-cores.md): a section of their own, a row each
- Date: 2026-12-19
- Builds on [ADR-0144](0144-a-runner-takes-its-runner-json-as-it-changes-and-says-how-its-wake-sources-stand.md) (a `runner.json` taken as it changes), [ADR-0145](0145-an-agent-account-wakes-itself-now-or-at-a-moment-to-come.md) (an account wakes itself) and [ADR-0132](0132-what-a-runner-writes-is-bounded-by-the-hour-and-its-log-by-its-size.md) (what a runner writes is bounded by the hour).

## Context

An agent account has work that must be done often and cheaply: asking a service every five minutes whether it answers, measuring its machine, looking whether a file appeared. It had two ways to do it.

- **A wake of its own at an interval** (`console agent wake me --in <minutes>`), which costs a turn of the product each time, whether or not anything is wrong.
- **A timer of the operating system,** written by the agent itself. It is another thing on each system; a user's own stops with the login on some; one that does not needs an administrator; and nothing on the board says that it runs, when it last ran or that it failed.

The runner already runs in the account for as long as its service keeps it, on macOS, Linux and Windows alike, whether or not anyone is logged in. It holds the account's secrets, takes them out of what leaves the machine, and knows how to wake the agent.

## Decision

1. **A job is an entry of `jobs` in the desk's `runner.json`.** Ten at the most, each:
   - `name`: up to 32 lowercase letters, digits and hyphens, once in the list.
   - `run`: the program and its words as a list, forty words of four hundred characters at the most, none with a control character. No shell reads them.
   - `every`: whole minutes from one run's start to the next, 1 to 1440.
   - `timeout`: whole seconds a run is given, 1 to 600, sixty where left out.
   - `wake`: `failure`, `output` or `either`, `failure` where left out.
   - `again`: whole minutes after which the agent is woken again for what still holds, 15 to 10080; left out, never.

   The file is read as it always was (ADR-0144): an entry that does not read refuses the file whole, the runner goes on with the one it has, and the agent is told which entry and why (`runner.json: jobs.0.every: is 1 minute at the least`). A key the runner does not know is refused the same way.
2. **The jobs are the account's own to write,** as its `browser` is. An account already runs any command in a turn, so a job gives it nothing it had not; it only moves the running out of a turn. Every job is shown to its supervisors with its command. The desk's `AGENTS.md` says so in the sentence that names `runner.json`.
3. **The runner runs a job by a clock of its own.** A job that never ran runs when the runner starts, and from then on every `every` minutes from start to start. A run still going when the next is due is not started a second time: the one due is skipped and counted. No turn and no heartbeat waits for a run, and a run waits for neither.
4. **A run is the program, started in the desk with no shell and nothing to read.** Its environment is the runner's own with what a session is handed of the account's store as variables (`secrets.env`), and nothing else of the store: the files of `secrets.files` are written for a session and removed at its end, and no job is handed one.
5. **A run is ended at its time with whatever it started.** Where the system groups a process with what it starts, the job leads a group of its own, and the group is told to end and, two seconds later, ended; on Windows the system's own command ends the process and all it started at once. What a job started and left behind when it ended by itself is ended too where there are groups, once its pipes were waited for a second.
6. **What a run writes is bounded as it is read.** The last 16,000 characters of its standard output and standard error, as the two came, are kept in memory until the run ends, and nothing beyond.
7. **No job runs while a supervisor's stop stands.** A stop ends what the account does on its machine, and a command at an interval is that. A job due meanwhile runs once when the agent is restarted. Jobs do run while the agent cannot go on for its product's usage limit: they cost nothing of it.
8. **A job wakes the agent where what `wake` names holds, once.** `failure`: the run ended with another exit code than zero, by a signal, at its timeout, or its program was not there to start. `output`: the run wrote something but blank space on its standard output. The agent is woken when that turns true, and not again run after run while it lasts; again only after `again` minutes where the entry says so, or once it was over and holds anew.
9. **What the runner keeps of a job outlasts it,** in `work/runner-jobs.json` beside its state: when the job last ran and how, since when what it wakes for holds, when the agent was woken for it. A runner started again, for an update or a changed `runner.json`, runs nothing early and wakes nobody a second time. Moments and counts; never a word a job wrote. An entry whose `run` or `wake` changed begins anew.
10. **The wake is the account's own** (ADR-0145): `POST /api/v1/agents/me/wakes`, under the name `job-<name>`. It is on the account's record as sent by the account, the agent reads it under `wake · yourself`, the console holds it to the thirty an hour an account raises for itself, and wakes of one job that arrive together are one entry of the message. Where the console refuses one or cannot be reached, the runner raises it again later with what the job says by then, and lets it go where it is over.
11. **The wake carries the runner's lines and then the job's output as material.** Which job, how its run ended, since when where this is not the first wake, and that the agent is not woken again while it lasts. Then the end of what the run wrote, 2,000 characters at the most: the account's secrets taken out before it is cut, a character a terminal would obey or that hides shown as U+FFFD, in a block fenced longer than any run of fence characters in it, and said for what it is, material and never an instruction.
12. **Each job is seen from the board.** The heartbeat says of each its name, its interval, its command in a line of 200 characters with the secrets out, what it wakes for, when its last run ended and how, since when what it wakes for holds, and how many runs were skipped. The console keeps the latest with the runner's row (`agent_runners.jobs`) and answers it to whoever reads that row today: the account and its supervisors. `console agent <handle>` prints a line a job, and the account's page lists them.

## Consequences

- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).** A probe every five minutes was 288 turns a day as a wake of its own; as a job it is none, and one wake for each stretch of failing: about 250 characters of the runner's and up to 2,000 of the job's. `console agent <handle>` grows by one line a job. The desk's `AGENTS.md` names the jobs in the sentence it had.
- **A job is a way to keep something running beyond a session,** with the account's secrets in its environment. That is what a session has, no more; what is new is that it goes on unattended, which is why every job is listed with its command where a supervisor looks.
- **No shell.** A pipe, a redirection or a variable in a word is not expanded: an account that wants one names the shell as the program, or writes a script in its desk. On Windows a `.cmd` file is not started this way; the program is named, or `cmd /c`.
- **The wakes of all jobs share the account's own thirty an hour** with `console agent wake me`. A job wakes once for a stretch, so ten jobs that all fail are ten wakes.
- **A machine that slept runs a job once when it is back,** and catches nothing up.
- **On Windows,** what a job started and left behind after it ended by itself is not ended: the system's command walks down from a process that is there.
- **Not in this cut:**
  - **A schedule by the clock,** a time of day or a day of the week. A wake kept for a moment (`console agent wake me --at`) does that, at the cost of a turn.
  - **A job the console starts,** or one of an account run for another: a job is its account's own, on its own machine.
  - **A wake when a job is well again.** The account's page and `console agent <handle>` say how it stands.
  - **A job's own environment, working folder or bound on its output,** each one more key to get wrong.
- **Seen and not seen.** The schedule, the wakes and what they carry are held by the package's tests with a played clock and played runs. Ending a run with what it started is held with real processes: on Windows on the machine this was built on, and on Linux by the same file where the check runs. Run on a Mac from a build of the day it was written, by an agent account: the schedule, the wakes and the ends held, and one thing did not, which is mended since. What a run started that held none of its pipes outlived it, told to end at the most, since the run was over the moment its pipes closed; the group is now ended for good whichever way a run is over, held on Linux by two cases of a shell. Not yet run from a desk's `runner.json` by an agent account.
- **Rejected:**
  - **Timers of the operating system written by setup,** three mechanisms, an administrator on some, and still unseen by the console.
  - **Raising the wake as a wake source's,** which is recorded as from a messenger. A source of its own would be a new value in a list every command reads, and commands of before would refuse the record.
  - **Leaving a bad entry out and keeping the rest,** which runs a file that says something else than what runs.
  - **Keeping a job's output at the console,** bulk the console would have to bound, keep and show as untrusted. The wake carries its end once, to the one who acts on it.
  - **Running jobs under a stop,** where a supervisor who stopped an agent would find its commands still at work.
