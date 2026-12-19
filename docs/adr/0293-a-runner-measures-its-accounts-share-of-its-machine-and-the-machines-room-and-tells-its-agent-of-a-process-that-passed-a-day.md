# ADR-0293: A runner measures its account's share of its machine and the machine's room, and tells its agent of a process that passed a day

- Status: Accepted; what a runner measures of the machine and how a Mac's free memory is read (point 1), how many processes a heartbeat names (point 2) and how the command and the page say it (point 4) are amended by [ADR-0298](0298-an-accounts-page-says-what-its-machine-uses-in-two-parts-the-whole-machine-and-the-accounts-share-and-a-runner-measures-the-work-of-all-the-cores.md): the work of all the cores, the pages that hold files counted as free to use, twenty processes named, and the page's two parts of what is in use
- Date: 2026-12-19
- Adds to [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), whose heartbeat says how an agent stands and now what its account holds of its machine, and to [ADR-0292](0292-a-runner-says-what-keeps-it-and-whether-that-ends-with-a-login-and-the-skill-says-a-systems-own-on-a-page-of-its-own.md), which had a runner say what it finds of itself.

## Context

Agent accounts share machines: several OS accounts on one, each with a runner, a product and whatever the agent started. A machine fills slowly, with what an agent began and no longer uses: a development server, a browser, a watcher, left running under the account after the turn that started it. Nothing ends them, since they are outside the session the runner ends.

- **Nobody could read whose share a machine's use was.** The console said which machine a runner was on and nothing of what the account held there. A person who found a machine slow looked from a terminal, account by account.
- **The agent that could end its own processes did not know they were there.** A session sees what it started, not what a session before it left.
- **A reading that names processes can carry secrets.** A command line holds tokens and addresses; a program's name alone does not.

## Decision

1. **The runner looks at its machine every five minutes**, the first time about a minute after it starts, by a timer of its own that no turn waits for. Each program a look runs is the system's own, run with no shell, with the system's own words (`LC_ALL=C`), given five seconds and a megabyte; what it prints is read as text someone else wrote, at most 5,000 lines. A figure the system gives none of is `null`, and a look that fails says nothing but a line in the runner's log.
   - **Of its own OS account**: how many processes, the memory they hold together, and the work they did since the look before, in hundredths of one core. On a Mac and on Linux from the system's listing of the account's processes (`ps -U <uid> -o pid=,ppid=,rss=,etime=,time=,comm=`). On Windows nothing: the system's listing of one account's processes takes the better part of a minute there, which is no look every five.
   - **Of the machine**: its cores, the load of the last minute, the memory there is and what of it is free to use, and the swap in use. Free to use is what the system would give without swapping: `MemAvailable` on Linux, the free, inactive and speculative pages on a Mac, the runtime's figure on Windows; the load and the swap are `null` on Windows.
   - **A process that lasts** is one of the account's that has run for more than a day, holds 64 MiB or more, is not the runner nor anything the runner's tree started, and is not a program of the system's own folders (`/System/`, `/usr/libexec/`, `/usr/sbin/`, `/sbin/`, `/Library/Apple/`). It is said by its program's name alone, the last part of the path, in printable ASCII and 40 characters at the most: never its arguments.
2. **The heartbeat carries the last look** as `load`, optional: when it was measured, the account's share with how many processes last, their memory together and the five largest by name, size and whole days, and the machine's room. The console keeps the latest in a column of its own (`agent_runners.load`, migration `0086`), keeps it while the runner is on the same machine and a heartbeat says none, as the one a runner starts with, and lets go of it when the machine's name is another.
3. **Who reads it is who reads the runner's record, and the machine's room an administrator.** The account's share is answered with `runner` of an agent account to its supervisors and to the account itself; the machine's own figures only to whoever administers the workspace, since a machine holds other accounts' work too. No new kind of event and no new kind of notification: the feed and the bell say nothing of a look.
4. **The command and the account's page say it.** `console agent <handle>` adds a line for the account's share with when it was measured, a line for the processes that last where there are some, and a line for the machine's room where it is answered. The account's page adds the same as rows of the runner's facts, the memory in use as the meter the page already draws for an allowance, with no tone: the console says of no share that it is too much.
5. **The runner tells its agent once of a process that passed a day**, with its next message and waking nobody for it: by name, size and days, the largest five and how many more, that what is no longer used is ended, and that `console agent me` says what the account holds. The runner ends nothing. A process is told apart by its number and when it started, within two minutes; the last 64 told are kept in the runner's state, so that a runner after a restart says none again.

## Consequences

- An administrator reads each account's share on its page and by the command, and the room of the machine it is on; a supervisor who administers nothing reads the account's share alone.
- An agent reads at most one note for a process, 200 characters for one named `node` and some 25 more for each further one named, five at the most, and three lines more of `console agent me` where its runner measures: its share, what lasts, and nothing of the machine unless it administers.
- What a process is named by can be chosen by whoever starts it, and a name is all that is said: the console takes it as a line of 40 characters and shows it as text.
- A Windows runner says the machine's cores and memory and nothing of its account.
- Two machines that call themselves by one name read as one where the console lets go of a look by the machine's name.

## Not decided here

- **The console raises no alarm of its own** when a machine nears its limits: no threshold, no event, nobody woken. Whether there is one, at what figures and whom it wakes is a person's decision. Until then an account that operates the machines can keep such a check as work of its own, reading what the command answers an administrator.
- **The agents' list does not say machines.** Which accounts share a machine, and each machine's room said once, is not on the list of agent accounts yet; the figures it would be drawn from are answered with the list.
