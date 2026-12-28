# Decisions: the runner's service and its machine

The service that keeps a runner running, the administrator's part in installing it, what a runner says of what keeps it, and what it measures of the machine.
The runner itself is in [runner.md](runner.md); how an account comes onto a machine is in [agent-accounts.md](agent-accounts.md).
How these pages are kept is in [README.md](README.md).

## ADR-0189, ADR-0199: On a Mac a named service starts the runner with the machine, and an administrator installs it

macOS has a second service, `launchd-daemon`, beside `launchd`: a unit of the machine's own that starts the runner with the machine, in no login, and runs it as the agent's OS account, never as whoever installed it.
A setup writes it only where it is named, and goes on with it wherever the machine reads its unit already.
The setup runs nothing of an administrator's: it writes the unit as a file in the account's home and says one whole line, which an administrator runs once.
The line installs the unit the setup wrote, checked against a sum the line carries, and nothing the account's copy came to hold since.
A runner in no login has no keychain and no screen, so its product is signed in from the account's store and nobody sees a window its browser opens.
Why: a Mac logs one account in by itself, and none while its disk is encrypted, so a Mac that agent accounts share comes back from a restart with one at work at the most; a setup runs in a session of the agent's product, where nobody types a password; anything that runs as the account can write its copy anew before the line is run.
Rejected: carrying the unit in the line, too long for anyone to read; checking the account's file and then installing it, which can change between the two; the daemon as what a setup writes on a Mac by itself, which takes an administrator and leaves the runner without a window.
Spec: [runner/the-service.md](../specs/runner/the-service.md), "The service"; [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Setting a machine up".

## ADR-0305: An administrator's line is plain commands, and ends by saying whether the runner runs

What a setup leaves to an administrator is one line of commands written out word by word: no script handed to a shell, nothing a shell works out as it goes, nothing removed.
It installs a copy only root reads, checked against the sum the line carries; what lies in the account's home the account moves itself; and it ends by the system's own answer: not loaded, loaded and not running, or running.
Why: an agent account that administers a machine runs the line, and its product's check of a command refuses a script it cannot read, which only a person lifts; a line that ended without a word left a runner down, and a loaded service is not one that runs.
Rejected: a script of root's in the line, which nothing reads before it runs; the command itself run as root, code the account can write; a loop that waits for the unit taken out, a script again; going by the process the system names, which it does before a program runs; root moving a file in a home, where a link leads it elsewhere.
Spec: [runner/the-service.md](../specs/runner/the-service.md), "The service".

## ADR-0292: A runner says what keeps it and whether that ends with a login, and a page says each system's own

A service says whether it keeps the process that asks, from what that process sees of itself and with nothing run, and whether a runner kept so ends with a login session of its OS account.
The runner asks as it starts and says the answer with its heartbeat; the console keeps it with where the runner runs and raises nothing for it, and it is shown only where a login keeps the runner, with what has it outlive one.
A setup says as it ends what a logout would end, and writes nothing unasked that takes an administrator.
The skill `running-an-agent` keeps what holds on every system, and each system has a page of its own among its references.
Why: a machine nobody sits at restarts and loses its logins with nobody asking, and which runner a logout ends has to be read before it comes; what is true of one system alone, in the skill every agent account reads, is read on the others too.
Rejected: a mark in each service's unit, exact, but every unit written before would read as changed, an administrator's line to run again; writing the machine's own service (ADR-0189) unasked on a Mac with no screen session, which takes an administrator the setup does not have; an alarm of its own for a runner a login kept that goes unheard, since the console tells of any runner unheard already.
Spec: [runner/the-service.md](../specs/runner/the-service.md), "The service"; [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Setting a machine up"; [what-is-yours-to-keep.md](../../skills/running-an-agent/references/what-is-yours-to-keep.md), "Your machine restarts, and a login ends".

## ADR-0335: A service's `PATH` goes on from the one it has, and what does not last is left out of it

A setup that runs again keeps the folders in the service's file and adds what is new in the `PATH` it is run with; it never writes that `PATH` in the other's place.
Left out are the folders that do not last, known by where they are: one for temporary files, one a product keeps its own data in, one of installed packages.
A new one comes in only where it is there and no link that is kept leads to it, and never at the cost of the refresh: where the system's command line would not carry it and no folder that is gone makes room, the `PATH` stands.
A link beside the folder it leads to does come in: the folder of a version is gone with the next update, and the service would name nothing that is there.
Why: a refresh is mostly run by the agent, within its session, whose `PATH` holds what the product made for that session and may lack what the login has; written as it was, the file changed at every refresh, an administrator's line to run again on a Mac, and could lose the folder of a tool the runner needs.
Rejected: a list of the folders products are known to add, wrong with their next version; asking a login's shell for its `PATH`, which runs the account's own start files and differs by shell; writing nothing of the `PATH` from a session, by which an agent could not add a tool it installed; dropping a folder that is not there now, which an unmounted disk is too.
Spec: [runner/the-service.md](../specs/runner/the-service.md), "The service".

## ADR-0293, ADR-0298, ADR-0301: A runner measures its machine and its account's share of it, and the page shows the two apart

A runner looks at its machine at an interval, waited for by no turn: what its OS account holds, the work of the machine's cores, its memory, and the account's processes that have run long outside the runner's own tree.
A process is said by its program's name alone, never its arguments.
The console keeps the last look alone, and answers the account's share to whoever reads the runner's record and the machine's part to an administrator of the workspace alone.
The account's page says the two apart, to whoever reads the machine's part in meters, which warn from `MACHINE_USE_NEAR` and say full from `MACHINE_USE_FULL`, else in words.
Under the list of accounts an administrator reads each machine once, with what each account uses of it (ADR-0350).
The runner tells its agent once of a process that runs long, and ends nothing.
Why: agent accounts share machines, which fill with what an agent started and left running, and nothing else says whose share a machine's use is; a command line can carry secrets, and a machine holds others' work too.
Rejected: the processor's work as a percent of one core, which passes a hundred and reads as a fault; the account's share read on Windows, where one account's processes are listed too slowly; a chart over time, since the console keeps the last look alone.
Open: whether the console tells anyone when a machine nears its limits, and at what figures.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "What the machine and its processes use"; [runner/the-heartbeat.md](../specs/runner/the-heartbeat.md), "The heartbeat"; [cli/agent-accounts.md](../specs/cli/agent-accounts.md), "Commands for agent accounts".

## ADR-0349: An account's work is counted from listing to listing, with what ended between

The work of an account's processes is counted from one listing of them to the next: what each that is in both used since, all of what one that began since has used, and, where the system says what a process's ended children used, as Linux does, what ended since through whoever waited for it.
Between two looks the runner lists them every two seconds while the cores are at work, less often the more processes a listing reads, its cost.
No stretch between two listings counts for more than the machine's cores did in it, or could do where the runtime does not say.
On Linux the listing is of the whole machine, so that what the account's processes started under another account, as through `sudo`, counts while it runs; root's runner follows nothing, all processes being under root's first.
A process's file is read after its parent's; one whose file is gone counts as ended, and all listed above it are read again.
On a Mac nothing says what ended children used: a process's time after it was last listed is not counted, nor one that began and ended between two listings, nor what runs under another account.
Why: the count was of the processes in both of two looks five minutes apart, and most of what an agent starts begins and ends between them: an account that kept the cores at work read as none.
A process is handed a child's whole life at its end: unbounded, a build under `sudo` read as none while it ran and as every core at its end, and a child that ended while a listing was taken was counted twice.
Rejected: the share of the processor a listing says of each process, averaged over its life on Linux and a minute on a Mac; a Mac listing's own sum over ended children, which adds nothing;
closer looks, which read the machine's memory too; a guess at what ended processes used; a listing's files read all at once, several times the cost;
the timer slowed by the time a listing took, far more than its cost while every core is at work; the whole machine's listing on a Mac, not measured.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "What the machine and its processes use".

## ADR-0350: A machine is read in one row, and its accounts as figures

On the Agents page a machine is a pane: its name with its system in the word people call it by and its cores, when it was measured, and its CPU beside its memory as meters, the swap under the memory only while any is in use.
Its accounts are cells under them, the one that holds the most memory first: who it is, leading to its page, and its work and its memory as figures, the work as a share of the machine's cores.
A cell's figures are of its own runner's last look, up to a look older than the one the machine's meters are of, since each runner looks at its own times.
A figure takes the tone of the machine's meter only where its account uses more than half of what the machine has, and, of a look older than the machine's, only where what the machine uses, less what the accounts with newer looks use, is more than half of what it has too: an account at rest is not marked for the work another does now, and one that holds the machine stays marked.
Of memory, more than half of the figure is enough, since what an account's processes share is listed for each of them and costs the machine once.
The figures stand beside the name while its longest word has room there and under it where it has not, and no name, a machine's or an account's, widens the page.
An unknown figure is left out, never said as none.
Why: an administrator asks of a machine whether it nears its end and then whose use that is; a bar an account, of memory alone, answered neither at a glance, and said nothing of the cores.
A colour on every busy account would mark those that are not the cause.
Rejected: the load of a minute here, which the cores' work says to more readers and an account's page keeps; each account's figure coloured by its own share, as its own page does; the system as its runner names it, a kernel's name and release.
Spec: [runner/sign-in-machine-and-chat.md](../specs/runner/sign-in-machine-and-chat.md), "What the machine and its processes use".
