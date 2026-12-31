# Decisions: the runner's service and its machine

The service that keeps a runner running, the administrator's part in installing it, what a runner says of what keeps it, what it measures of the machine, and the runner the console keeps itself, on no machine.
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

The work of an account's processes is counted from one listing of them to the next: what each that is in both used since, all of what one that began since has used, and what ended since, through whoever waited for it.
Between two looks the runner lists them every two seconds while the cores are at work, less often the more processes a listing reads, and every ten on a Mac.
No stretch between two listings counts for more than the machine's cores did in it, on Linux by the system's own count, since the runtime's leaves out the kernel's network time, or could do where nothing says it.
On Linux the listing is of the whole machine: what the account's processes start under another, as through `sudo`, counts while it runs; root's runner follows nothing, all processes being under root's first.
A process's file is read after its parent's; one whose file is gone counts as ended, and all listed above it are read again.
On a Mac `osascript` asks the system's `proc_pid_rusage` for the times; what runs under another account counts at its end.
Missed there is what a process used after its last listing where its parent ended first, and always where nothing answers.
Why: the count was of the processes in both of two looks five minutes apart, and most of what an agent starts begins and ends between them: an account that kept the cores at work read as none.
A process is handed a child's whole life at its end: unbounded, a build under `sudo` read as none while it ran and as every core at its end, and a child that ended during a listing counted twice.
Rejected: the share of the processor a listing says of each process, averaged over its life on Linux and a minute on a Mac; a Mac listing's own sum over ended children, which adds nothing;
closer looks, which read the machine's memory too; a listing's files read all at once, several times the cost;
the timer slowed by the time a listing took, far more than its cost while all cores work; the whole machine's listing on a Mac, not measured.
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

## ADR-0380: The console runs an account with no machine by the one runner there is, in one role

A role of the image, `runner`, runs the accounts whose settings say `runs: hosted`, each with `createRunner` of the package, given a host without a machine: rows for its state, a folder that lasts as long as a call, the console's API in the same process.
All of them run in one process, with no listener and no container for an account; one process works at a time, by a lock of the database, and every write names the process that has the account.
Over a control database the one role serves every workspace, each over its own database and secret: a workspace in use has all its accounts running, a quiet one those something waits for.
A runner on a machine stands back while the settings say `hosted`, and the console waits while one is heard.
A deployment that does not start the role offers none of it.
Why: a person who has a subscription and no machine that stays on had no way to have an agent account; the products work at their provider's cloud, so that what is left here is to hand messages over, which many accounts share one process for.
Rejected: a second, smaller runner for this, whose rules would drift from the first; a container an account, which costs memory for an agent that works elsewhere and a right to start containers; the work in the `worker`, whose jobs any number of processes run at once; products that work where the runner is, which would be other people's code run beside everybody's accounts.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md).

## ADR-0386: A product's sign-in at the console is one account's, opened for one call

The sign-in of its product an account works with is a row of its own, sealed under the workspace's secret with the account and the product inside, and opened only by the process that has the account, for one call, into a folder of that call.
What the product renewed is sealed back over the writing it was handed, by a number drawn anew at every writing, and over no other.
A call is over once that is done, and its folder goes only then: a product's old sign-in is worth nothing once it has a new one, so the new one is never the thing that is thrown away.
Why: a sign-in is a person's, and one of them used for another's work is what must never happen; so it is bound where it is kept, held to one process as it is opened, and gone from the disk with the call.
Rejected: a home an account that stays on the volume, which every later fault could read; the account's secret store, which its agent reads; a count of the writings, by which one linked after another was taken away could pass for it.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "The sign-in of its product".

## ADR-0387: Whoever supervises the account links the sign-in by their own hand, and it is used while they do

Linking is an act at the console's own pages by whoever supervises the account, a person or an agent account, signed in there themselves: by the product's own command of signing in, which the role runs and whose link and code that one session alone is shown, and no token or command of theirs,
or by the file a machine keeps the sign-in in.
Whoever begins it answers for whose sign-in it is.
Once they supervise the account no more it is not used.
Why: the link signs whoever opens it in, so a token or a command that could begin one could have somebody sign in for it; and an account that passed to another manager would otherwise go on with the sign-in of the one before.
What holds is the system's part: the link and the code go to the session that began it alone, what the console shows once has a form a transcript is cleaned of, and the record says who linked it.
Rejected: a person alone, since a limit goes by role or risk and never by kind ([ADR-0180](agent-accounts.md)); a link any supervisor reads; a sign-in that outlives the supervision, which the page would have to ask the next manager to notice; a form for a password or a sign-in page of the console's own, which would stand between a person and the product.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "Linking one".

## ADR-0388: A product's command is fetched at run time, by a digest written in the code

The image ships no product.
The role fetches the version a driver was tried with from a registry of packages into its own volume, holds the file and the command in it to digests written in the console's code, runs no script of the package's, and never runs a command whose digest is another.
Another version is a change of the code, with the driver tried against it.
Why: a product is its maker's, under terms by which the image may not carry it, and larger than the image; what runs beside people's sign-ins has to be the file its maker published, whoever answers for the registry that day.
Rejected: the package manager's own install, which runs what a package says and resolves a version anew; the digest the registry answers with, which whoever answers for it writes; the newest version, which nobody tried the driver with; a command the operator puts in the image, which every operator would do again at each release, and may do still with a volume filled beforehand.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "The product's command".

## ADR-0389: Whoever linked a sign-in is told before it ends, and what comes meanwhile waits

At the console the end of a product's sign-in is told to the person who linked it, seven, three and one days ahead and once it is there (ADR-0404), and the account runs no more until one is linked.
An environment's is told the same way to whoever made it.
What comes for it stays among its signals, in order, and its runner goes on from the last one it took.
Why: nobody else can link it again as theirs, the account's manager among them, and the agent, which a machine's runner wakes for it, has no way to; a runner that went on asking a product that refuses would hand each message over in vain.
Rejected: telling the account's manager, who may be another; one word at the end, when the work already stands.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "The end of one".

## ADR-0390: A runner at the console is signed in by the deployment, for one run, and an environment by whoever supervises, for a time

The role makes a session of the account for each run of it, short, moved on while the run lasts and removed with it; its hash is in the database and its secret in the process alone.
It opens what the session of a command on a machine opens, and stands in no list of the account's sign-ins.
Why: there is no machine to approve a sign-in on, and the role holds the database and the secret everything is sealed with already, so that a session it asked a person to approve would guard nothing; one that ends within minutes of a process that was cut leaves nothing to find.
Rejected: a way into the API for the role with no session, a second set of rules beside the guards every request passes; a session that lasts, kept sealed; a token of the account's, which opens less than its runner needs.

An environment a product works in, away from every machine, is given a session of the account too, made for it by whoever supervises the account: named, shown once, ending on a day, listed with its maker and last use.
Whoever holds it is the account, its secrets among it, and a role given to an account is given to whoever supervises it.
It is good while whoever made it is in and supervises the account, asked at every request, as a sign-in of the product's is: they alone were shown it.
Why: a setup script runs before anybody could approve a sign-in, and a session that lives by its use would never end where nobody looks.
It is made by hand on the console's own pages, by no token and no command, as a sign-in is linked, and its maker answers for where it goes (ADR-0387): no agent of a person's holds another member's credential (ADR-0084).
Rejected: a token the account makes, which reads no secret and reports no turn; a sign-in that lasts while it is used, or outlives its maker's supervision; one among the account's own, which signing out everywhere else would end; one held to the roles its maker holds, which keeps little from whoever tells it what to do and may lock out the last administrator.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "Signed in as itself, by the deployment".

## ADR-0392: An account moves between a machine and the cloud by its settings, and the runner that lets go leaves the next one what it keeps

Moving is one change of the settings by a supervisor: `runs`, `driver` and `cloud` together.
Its runner ends between two turns and leaves the next what it keeps: how far it is in the account's signals, which its agent has not read, what its wake sources keep; ids and moments, never a word.
One that begins on a machine asks for it first, whatever it begins for, and waits while the console's own has the account.
Whose turn it is goes by the runner last heard of: what is left is taken from that machine alone, in the place of all that stood, and let go of once a runner that went on from it was heard.
Where a turn ran is written with it: what may go on at a product away is not called ended by the runner of a machine, nor what ended with a machine said to run.
A machine not heard of for ninety seconds is not waited for: the console's own begins from the console's record, and takes what that machine had put by once it is back.
Until a machine's runner asked for what the console's own left, nothing it says is taken but a wake, by its key: one that slept through a move would stop the other and leave an older state over its own, and a messenger may have handed the message to it alone.
Another `cloud.session` than the settings named before is gone to once: a reset does not go back to it.
Where the settings name no place at the product, the account waits until somebody names one.
What is on the machine alone the account brings along before, by itself (ADR-0412).
Why: two runners that each went by their own file would hand over twice what one had done, or never what one had put by; and what is lost in a move is lost because nobody was told of it.
Rejected: the last signal's number alone; a runner that carries its conversation along, which no product takes; a change that waits for a word of the machine it leaves, which may be the one that broke; files of the desk copied to the console, which are the repository's to carry.
Spec: [runner/at-the-console.md](../specs/runner/at-the-console.md), "Moving between a machine and the cloud"; [cli/agent-accounts.md](../specs/cli/agent-accounts.md).
