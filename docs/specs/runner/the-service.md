# The service

A page of [the runner's specification](../runner.md).

A service is the module that keeps the runner running across restarts of the machine, a platform each: `launchd` on macOS, `systemd-user` on Linux, `task-scheduler` on Windows;
and for a Mac nobody is logged in at a second one, `launchd-daemon`, which a setup writes only where it is named ([ADR-0189](../../adr/runner-service.md)).
It says what to write and what to run, and `console agent setup` does it ([cli/setting-a-machine-up.md](../cli/setting-a-machine-up.md)):

```ts
interface Service {
  readonly name: string;
  /** The platforms it keeps a runner running on, as the runtime names them. */
  readonly platforms: readonly string[];
  /** Whether a setup writes it only where it is named; of the others, a platform's first by name is written where none is. */
  readonly named?: boolean;
  /** Whether the runner it keeps is in no login of its OS account: started with the machine, with no screen and no keychain a login unlocks. */
  readonly withoutLogin?: boolean;
  /**
   * Whole files with their modes; commands in order, each with what it adds to the environment,
   * whether it may fail and what is left to do where it did, and how often it is tried; the
   * commands that have the system read a file written again without ending the runner; where
   * the runner's lines are kept; and what is left to an administrator of the machine, where
   * the service takes one: the file the system reads, the text it is to hold, and the one line
   * that puts it there, which a setup says and never runs. Or why it cannot.
   */
  plan(input: { desk: string; home: string; uid: number | undefined; user?: string; program: string[]; path: string | undefined }): ServicePlan | { problem: string };
  /** The `PATH` in a file it planned before, which a setup that runs again goes on from: `null` where the file says it in a way not known for sure, nothing where it says none; without it, the `PATH` that setup runs with is written each time. */
  pathIn?(text: string, home: string): string | null | undefined;
  /** Whether it keeps the process that asks, by what that process sees of itself, and whether a runner kept so ends with a login session; nothing where it does not keep it. */
  keeping?(seen: { env: Record<string, string | undefined>; parent: number; user: string; home: string; exists(path: string): Promise<boolean> }): Promise<{ login: boolean | null } | undefined>;
}
```

**The `PATH` a service starts the runner with** goes on from the one it has ([ADR-0335](../../adr/runner-service.md)), under every service alike.
A first setup writes the `PATH` it is run with.
A setup or a refresh after it keeps the folders the service's file has, in their order, whatever the `PATH` of that moment lacks, and adds those that are new there, each behind the folder before it in that `PATH`, so that one put in front, a newer runtime's say, is found first.
One that is new comes in only where it is there now, and where no link the service has leads to it: a link that is made anew for every shell is the same folder by another name.
Where the service has that folder itself, a version's say, the link to it comes in: the folder goes with the version, and the link stays.
A home that is itself reached through a link, `/home` for `/var/home` on some systems, makes no folder in it a link.
Where what starts the runner would so be longer than the system's command line carries, the folders of the service that are not there now make room, those behind first and no more than it takes; where that is not enough, the `PATH` stands as it is.
An account moved to another service of the platform goes on with the `PATH` of the one it had.
A `PATH` changed by hand is read as the system reads it; one written in a way this does not know is written anew from the `PATH` of the moment.
What was left out, not added or not read is said in a line, whether or not the file was written.
What does not last is left out, of the file as of the `PATH`:

- a folder for temporary files: this process's own, the one `XDG_RUNTIME_DIR` names, and the system's (`/tmp`, `/var/tmp`, `/var/folders` on macOS, `/run/user` on Linux, `Temp` of the account and of Windows).
  A link there that leads to a folder that lasts, as what manages a runtime's versions makes for one shell, is written as that folder;
- a folder a product keeps its own data in (`~/.claude`, `~/.codex`), where it puts what a session is given;
- a folder of installed packages (`node_modules/<package>/...`, `node_modules/.bin`), which goes with the package or the project: npm puts the `.bin` of the folder a command is run in, and of each one above it, ahead of the `PATH` of what it runs.

A folder where a program the agent works with is found is not left out: `claude`, `codex`, and `console`, which may be installed in a project, but not one that `npx` or its kind fetched for one run.
One of `node_modules` at a drive's root of Windows is left out all the same, since any account of the machine may put a program there.
A folder that is no whole path is left out too: what a service finds by it depends on where it is started.
So a refresh the agent runs in its session writes nothing where nothing is new, in that session or the next, and one run in a terminal after it neither.
A folder the service has that is not there now stays, since a disk that is not mounted looks the same, and so does one the `PATH` no longer names: for a `PATH` begun anew, the service's file in the account's home is removed and the refresh is run from a shell that has the account's whole `PATH`.
On Windows the folders Git's shell puts ahead last, so a refresh in a session of a product that runs its commands there takes them in, once.

**A runner says what keeps it** ([ADR-0292](../../adr/runner-service.md)).
As it starts, the runner asks the services of its platform whether one keeps the process it is, a service written only where it is named first, and says the first that does with every heartbeat, as `kept`: the service's name, and whether a runner kept so ends with a login session of its OS account.
Each service tells from what a process sees of itself and runs nothing for it.
`launchd` and `launchd-daemon` keep a child of the system's launcher alone (a parent of 1), and go by the name the launcher hands what it starts (`XPC_SERVICE_NAME`), which is the unit's label, the launch agent's or the daemon's of this OS account; where the process is handed none, by the unit being where the launcher reads it.
A launch agent ends with the login it was loaded into, a logout or a restart of what draws the screen: `login` is `true`; a daemon is the machine's own: `false`.
`systemd-user` goes by the number of the account's own systemd, which systemd hands what it starts (`MANAGERPID`), where that is the process's parent and the unit is there in the account's home:
a terminal of the desktop and a shell of the agent's are handed the number too, and a runner typed there is no child of it, as one typed in a shell of the agent's is no child of a Mac's launcher.
It says `false` where lingering is on for the account, a file by the account's name in `/var/lib/systemd/linger`, and `true` where it is not.
`task-scheduler` goes by the variable its own lines name their process in, where that is the process's parent, and says `true`: its task runs in the account's logon alone.
Where no service keeps the process and every service of the platform can tell, `by` is `null`; where one cannot tell, a service of a console's own that has no `keeping`, the runner says nothing.
It looks once: what changed since, lingering turned on say, is said by the runner that starts next.
`console agent <handle>` and the account's page say it only where `login` is `true`, with what has the runner outlive a login ([cli/agent-accounts.md](../cli/agent-accounts.md)); the console keeps it with where the runner runs and raises nothing for it.

**A keeper of one's own**, a unit written by hand, a container's restart policy or a supervisor of processes, is one the command does not know, and its runner takes itself for one started by hand (`by` is `null`).
It works the same, and ends in two ways its keeper has to be set for:

- After an update of its command, and when it is asked to stop, it ends with `0`: the keeper starts it again after every end, and not after a failure alone.
- Beside another runner at its desk it starts nothing, writes `Another runner works at this desk (process 4711)` to its error output and ends with `1`, at every start until that one is gone: the keeper leaves ten seconds between two starts and never gives up.

It also takes its time to end where the console is slow to answer, nineteen seconds at the most from when it is told to stop: a keeper that kills what it asked to stop gives it twenty, and a container's gives ten where nothing else is said (`stop_grace_period`).
An install of its own command that goes on by then takes longer ([Updates](updates.md)).

In a unit of systemd's that is `Restart=always` and `RestartSec=10`: with a delay of its own, a tenth of a second, systemd gives up after five starts within ten seconds.
With `KillMode=mixed` beside them a stop tells the runner alone, which ends the rest in its own order.
A container's `restart: always` does it as it is.

**The machine is held awake while the runner runs** ([ADR-0140](../../adr/agent-accounts.md)), by the runner itself and not by its service, so that a runner started by hand holds it too: a helper of the system's own, started when the runner starts and ended when its process is gone, which needs no administrator and changes no setting.
`/usr/bin/caffeinate -i -s -w <pid>` on macOS; on Windows a script handed to `powershell.exe` encoded, which asks the system to stay awake (`SetThreadExecutionState`) and waits for the runner's process; `systemd-inhibit --what=idle:sleep --mode=block` around a wait for that process on Linux.
The runner says in its own lines whether it holds.
A sleep someone asks for and a lid that is closed are not held off.

**A runner that did not run says so.**
A machine that sleeps all the same leaves its agent unheard, and awake again neither the agent nor whoever keeps the machine knows that it slept.
So the runner looks at the clock with every heartbeat's timer, and again before it hands a message over, since a timer that counts no time the machine sleeps in fires a while after it woke: where the clock is a minute or more past where such a timer leaves it, the runner did not run in between, a process that runs being never a minute late for a timer of its own.
It reads the clock alone, which is the same on macOS, Linux and Windows, and no log of a system's.
So it knows that it did not run and not why: a process that was held and a clock that was put forward read the same, and the runner says the machine was asleep, most likely.
It says the stretch in a line of its own, and to the agent with the next message it hands over, ahead of the signals, under a header that carries the session's mark:

```
[console k3f9a2 · runner]
The runner did not run from 2026-11-10T23:12:40+09:00 to 2026-11-11T08:57:05+09:00, 9 hours 44 minutes: this machine was asleep, most likely, and nothing reached you meanwhile. Say so to whom you report to, from when to when.
```

Each moment is written as the command prints one, with its day, in the workspace's zone where the login kept one.
Stretches that follow one another before a message is handed over, as on a machine that wakes for a moment and sleeps again, are said together: how long they lasted in all, between when, and how many they were.
It is said once, in the turn that follows anyway: the runner begins no turn for it, since a turn begun the moment a machine wakes may find no network yet, and a machine that wakes for moments would begin one each time.
It counts as said when it was handed over, as everything the runner says of its own does: a message that could not be handed over leaves it for the next one, a product that never took the message it was in is not told again, and a runner that ends keeps nothing of it.
The line says whom to tell, and the desk's template says nothing of it ([ADR-0146](../../adr/agent-accounts.md)): it is read when there is something to tell, in a desk written before too.
Held by tests against a clock of their own, and not seen on a machine that slept yet.

`launchd`, for macOS, plans a launch agent of the agent's own OS account: the unit `~/Library/LaunchAgents/ai.skillcdn.console.runner.plist`, which starts the runner in the desk when the account logs in (`RunAtLoad`) and again whenever it ends (`KeepAlive`), with the `PATH` above, so that the product is found where it was, and its lines in `~/Library/Logs/ai.skillcdn.console.runner.log`;
then `launchctl bootout gui/<uid>/ai.skillcdn.console.runner`, which fails where none was loaded, and `launchctl bootstrap gui/<uid> <unit>`.
The unit gives the runner twenty seconds to end once it is asked to (`ExitTimeOut`), the least any of these services gives: the runner's whole end is held under it, counted from when it is told to stop ([Wake sources](wake-sources.md)).
Nothing of it needs an administrator's rights, and so the runner runs while the account is logged in at the machine: that the account is logged in when the machine starts is for whoever prepares it.
The unit holds no secret: the runner signs in with what the command keeps.
What a path or a login holds is written as text of the unit.
Written from the system's own documentation, and run on a Mac from an invitation's line (2026-11-20), where an account worked a day under it.

`launchd-daemon`, for a Mac nobody is logged in at ([ADR-0189](../../adr/runner-service.md)), plans a launch daemon, a unit of the machine's own that the system starts with the machine and runs as the agent's OS account:
for a Mac several agent accounts share, where the system logs one account in by itself, or one whose disk FileVault locks, where it logs none in.
It is written only where a setup names it (`console agent setup --service launchd-daemon`), since a daemon is put on the machine by an administrator and a setup has no administrator's rights.
The unit is the launch agent's with three things more: its label names whose it is, `ai.skillcdn.console.runner.<OS account>`, since the machine keeps one list for every account;
`UserName` is that account, so that the runner never runs as whoever installed it; and its environment says `HOME`, `USER` and `LOGNAME` beside the `PATH`, which a login says to what it starts and nothing says to a daemon.
The runner's lines are where the launch agent's are.
The plan's one file is that unit in the account's home, `~/.config/skillcdn-console/<label>.plist`, never in the folder a login loads its units from; it has no command;
and it says apart what an administrator does, as one line for a shell of their own ([ADR-0199](../../adr/runner-service.md)).
The line is plain commands, joined by `&&`, `||`, `|` and `;` and each written out word by word ([ADR-0305](../../adr/runner-service.md)): no script is handed to a shell, no word is a variable or what another command prints, and nothing is removed.
So whoever runs it reads all that root is to run, a person or an agent account that administers the Mac, and so does what checks a command before an agent's product runs it, which refuses a script it cannot read.
First the unit is installed, and never the account's file as it stands, which whatever runs as the account could have written anew since the line was said.
`sudo install -o root -g wheel -m 600` reads the file once into a file of root's own, `/var/root/<label>.plist.new`, which only root reads and the system loads nothing from; `sudo shasum -a 256 -c` checks that file against the SHA-256 of the unit the setup wrote, which the line carries;
and `sudo chmod 644` and `sudo mv -f` give it the unit's name, `/Library/LaunchDaemons/<label>.plist`, whole and at once, since the system loads a daemon only from a file that is the administrator's and that nobody else writes.
A file that does not check installs nothing: the line says `Nothing was installed: run the setup again, and the line it says then.` and ends there, with the machine as it was; what was read stays in root's home until the next line writes over it.
Then, where that succeeded: `sudo launchctl bootout gui/<uid>/ai.skillcdn.console.runner`, and the launch agent's unit moved to `~/.config/skillcdn-console/ai.skillcdn.console.runner.plist.aside`, out of the folder a login loads from, so that no login starts a second runner for an account set up with one.
The account moves it itself (`sudo -u <OS account> mv -f`): root moves nothing in a home, where a link could lead it elsewhere.
Then `sudo launchctl bootout system/<label>`, since a unit is read when it is loaded, and `sudo launchctl bootstrap system` of the unit.
The three that take something out fail where nothing was there, and say nothing.
The system takes a unit out by ending its process, and refuses the unit that comes in its place until that process is gone (`Bootstrap failed: 5: Input/output error`).
A process that does not end when it is asked to is killed after the unit's `exit timeout`, which `launchctl print` says: the 20 seconds the unit gives it, and the system's own 5 for a unit written before 0.8.0.
A runner whose agent is at work takes more than those 5, since it ends its product first and then closes the session at the console: 5.6 seconds on a Mac (2026-12-23), where the system had killed it before and the next runner found the session open.
So the unit is tried three times, the waits before a try 3, 7 and 15 seconds, and only the last try says why it failed.
Then the line says what the system has of the service, one of three things, and only the last with a status of 0:

- **Not loaded,** where no try succeeded or `sudo launchctl print system/<label>` finds no service: `The unit is installed and not loaded: the runner of <OS account> is down.`, to run the line again in a minute, and that command, which says what the system has of it.
- **Loaded and not running,** where that command does not say `state = running` five seconds after the load: `The unit is installed and loaded, and the runner of <OS account> does not run.`, with the runner's log and that command to find out why, and that the line run again ends the same until the reason is gone.
  So ends a program that is not there, a log the system cannot open, and a runner that ends as it starts.
- **Loaded and running:** `The unit is installed and loaded, and the runner runs, as <OS account>.`

The look comes at five seconds because right after a load the system names a process where no program came to run, and because ten seconds after a start it starts one that ended again, which reads as running too.
A runner that ends later than that is not seen by the line: the account's page says whether it is heard from.
The line ends the runner that runs, so it is never run from a session of the account the runner is for, which the setup names beside it.
A setup says the line and runs none of it; it reads the file in `/Library/LaunchDaemons`, which any account may, and says the line for as long as that file does not hold what it wrote.
Where the file there holds another unit, one that names the folder of an older Node.js say, a refresh has mended the account's copy alone: the setup says beside the line that the runner goes on with the unit there, and with what that names, until the line is run.
Where that file is there, a setup that names no service goes on with the daemon, a first one and a refresh alike and whatever became of the account's copy, and writes no launch agent beside it.
An OS account whose name holds more than letters, digits, periods, hyphens and underscores, begins with a period or a hyphen or is longer than sixty-four, or whose home holds a line break or another character nobody sees, is planned nothing, and the plan says why.
A runner kept so is in no login of its account: it has no screen, so a browser started with its window opens, seen on a Mac with Google Chrome, and nobody can see it or act in it ([runner.json](runner-json.md), `browser`);
and it has no keychain a login unlocks, so a product or a tool that keeps its sign-in there is signed in another way ([the `claude` driver](the-claude-driver.md#claude-codes-model-stopping-and-signing-in)).
Where FileVault is on, the disk waits to be unlocked at the machine after a restart, by whoever may, and the runner starts then.
A test holds the unit, the line and what is refused, and runs the line in a shell with stand-ins for `sudo`, `install`, `shasum`, `sleep` and `launchctl`: its order, what a copy that does not check stops, the tries, and each of its ends.
What was seen of this unit on a Mac, and what was not, is in [what was not seen run yet](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).

`systemd-user`, for Linux, plans a unit of the agent's own OS account, kept by that account's own instance of systemd: the unit `~/.config/systemd/user/skillcdn-console-runner.service`, which starts the runner in the desk and starts it again ten seconds after it ends (`Restart=always`), with the `PATH` above;
then `loginctl enable-linger <uid>`, and `systemctl --user daemon-reload`, `enable` and `restart` of the unit, so that a unit written again is the one that runs.
Its lines are in the account's journal (`journalctl --user -u skillcdn-console-runner.service`).
It needs no administrator's rights.
A stop tells the runner alone (`KillMode=mixed`), which ends its product, its jobs and an install of its own in its own order; by itself systemd tells everything its unit started at once, and an install told so is cut between the old command and the new, which leaves the machine none.
What the runner did not end is killed once it ended, however it ended, with no word before: a command the agent left running, say.
So is all of it, the runner among it, after the ninety seconds systemd gives a stop where the account's own settings say no other time.
A unit written before this line was has it from a refresh on (`console agent setup --refresh`), and a runner that runs is stopped so from then on; until then a stop tells everything at once, and nothing says so to anybody.
The account's systemd is there while the account has a session, or always once lingering is on for it, which also starts it with the machine: the account asks for lingering itself, which Ubuntu allows, and where a system keeps that for an administrator the service is loaded all the same and setup says what is left to do and who does it.
The system answers that request before the account's systemd is there, so the command after it is tried for ten seconds; and that systemd is reached through the folder the system keeps for the account (`XDG_RUNTIME_DIR=/run/user/<uid>`), which a shell entered from another account is not told of.
A refresh that wrote the unit again runs `systemctl --user daemon-reload`, which ends nothing that runs: without it the system goes on with the unit it read before.
What a path or a login holds is written as words of the unit: on one line, quoted, with what the system reads as a specifier or a variable said as itself.
A dollar sign is a variable to the system in the command line alone, and is said twice there; the desk's directory, which is the rest of its line, and the `PATH` carry one as it is.
The `PATH` of a unit changed by hand is read as the system reads it, the last one said and `%h` for the home folder; one said with another specifier, or quoted in a way the setup does not know, is not read, and the setup writes its own as if there were none.
Run on Ubuntu 24.04 with systemd 255 (2026-11-11, under WSL), from the command installed with npm and an invitation's line: the unit loaded, the runner heard from, started again ten seconds after its process was ended from outside, lingering turned on by the account itself, and a unit changed by hand written again and read.
The stop was run there too (2026-12-25), the unit as it is written under another name, with stand-ins for the console, the product and the package manager: with a product at work, an install under way and a command of the agent's still running; with the runner killed, and ended for an update; past the time a stop is given; and with the line read anew under a runner that ran.
Not seen there: a restart of the machine, an OS account with no session at all, and a product, none being signed in on that system.

`task-scheduler`, for Windows, plans a scheduled task of the agent's own OS account, called by whose it is, `SkillCDN Console Runner (<account>)`, since a task is the machine's and one list holds every account's:
its definition `~\AppData\Local\skillcdn-console\runner-task.xml`, then `schtasks /Create /TN <name> /XML <definition> /F`, which registers it in place of the one that was there, `schtasks /End`, which ends the one that runs, and `schtasks /Run`.
The task starts when the account logs on, as the account that registered it, with none of the limits a task has by itself: it is not ended after three days, not kept from a battery, and not run below everything else.
Nothing of it needs an administrator's rights, and so the runner runs while the account is logged on at the machine, as on macOS: the system refuses an account a task of its own that runs with nobody logged on, and that the account is logged on when the machine starts is for whoever prepares it.
The system starts a task once and in a window, gives it the account's environment, keeps nothing it writes, and ends it by ending the one process it started.
So what the task starts is one line of the system's own shell, in no window, which starts the runner in the desk with the `PATH` above, adds what it writes to `~\AppData\Local\skillcdn-console\runner.log`, a line at a time, putting the log aside first where it is full,
starts it again ten seconds after it ends, and tells it which process keeps it (`CONSOLE_RUNNER_KEEPER`, that process's number): a runner told so looks for that process every two seconds and stops when it is gone, so that ending the task ends the runner.
A runner that was left all the same, the same program started with the same words to their end, is ended with what it started before another begins: one runner for the account.
A desk that is gone is a line of the log, and nothing is started.
A refresh that wrote the definition again registers it, which ends nothing that runs: the next start is with what was written.
What a path or a login holds is written as words of that shell, each whole, with a percent sign said by its number, since the system fills a variable in where it reads a name between two; and as text of the definition in the letters every encoding shares, a letter beyond them by its number, since the system reads a definition that names no encoding in the machine's own.
A quote, which a task's command line does not carry, and a line longer than one carries are why no task is written.
Run on Windows 11 (2026-11-12), from an invitation's line against a console on the same machine, in an account of the administrators' group from a shell without their rights: the task was registered and started and the runner heard from, and a turn of Claude Code ran under it; the runner's process ended from outside, it ran again ten seconds later;
the task ended, the runner was gone within five seconds and nothing started it again until the task was run; a definition changed by hand and registered so was written and registered again by `--refresh`, with the runner left running; and a task that would run with nobody logged on was refused.
Not seen there: the account logging on, which is what starts the task from then on, a restart of the machine, an account with no administrator's rights at all, and an account of a domain.
