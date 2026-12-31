# What the runner watches: the sign-in, the machine, the chat

A page of [the runner's specification](../runner.md), beside [A session's life](a-sessions-life.md).

## When the product's sign-in ends

- **The runner knows when its product's sign-in ends, and tells its agent ahead** ([ADR-0261](../../adr/runner.md)).
  The end is the day of the secret the product is handed as its sign-in, that day's start in UTC, where the account's settings map the variable the product reads a token from to a secret the account's store holds; else what the product says of itself, where its driver can ask (`claude`); else nothing is known, and nothing is said.
  A product that renews its sign-in by itself (`codex`) is not asked.
  The runner looks when it starts, every six hours, when the account's store changed, and once the turn that carried its word is over; an end that does not read is not known until a look reads one.
  The product is asked beside the runner's other work, so the end is said with a heartbeat once it is known and never waited for: at the console the question waits for its place among everybody's calls ([ADR-0380](../../adr/runner-service.md)).
  One that found none within ten minutes gives the wait up and is asked again at the next heartbeat, and one that waits as the runner ends is let go of.
  The word is the runner's own, under its header, 7, 3 and 1 days before an end the product reports and 14, 7, 3 and 1 days before a secret's day, each lead once for a period of a sign-in:
  `Your product's sign-in ends: Claude Code is signed in until <moment>, in 2 days, by the product's own word. Renew it before then, with the longest-lived sign-in the product offers: <what the driver names>. Do what of it you can yourself, and ask whom you report to only for the step a person must take.`,
  then how the new sign-in is kept so that the runner sees it and how often this is said, 1,200 characters at the most.
  An agent at rest is woken for it, a turn the record says the runner began (the fact `woken: "sign_in"`, with `until`); an agent at work reads it with the next message it is handed, ahead of the signals, and one message carries it with the other words of the runner's that are owed.
  An end read a day or more after the one kept begins a period anew, with the lead it begins inside taken as said: a sign-in that was renewed, or one whose end moves on as the product is used, is not announced.
  A runner whose state keeps no end tells an account that is inside a lead at once.
  An end that passed owes no word: the product's failure says it, as `sign_in`.
  The heartbeat says the end (`signIn`), and the console tells whom the account reports to, three days and one day ahead and at the end, by [a notice](../rest/notices.md) that stands until the end is another.
  A sign-in secret that carries no day is said once for a value, with a message and waking nobody, with how the day is set without the value being typed again: `console secret <name> | console secret <name> --set --expires <day>`.
  A session that is open when that secret is set again ends once nothing goes on in it, and the next one starts with the new value, in the same conversation.
  Between its restarts the runner keeps `signIn` in `work/runner-state.json`: the end the leads are counted for, the smallest lead said for it, and when the secret was set that was said to carry no day.

## What the machine and its processes use

- **The runner measures its machine, and tells its agent of a process that passed a day** ([ADR-0293](../../adr/runner-service.md)).
  Every five minutes, the first time about a minute after it starts, by the heartbeat's timer and waited for by no turn, the runner looks at what its OS account holds and at what the whole machine uses, and says what it found with the heartbeats after, as `load`.
  On a Mac and on Linux the account's processes are read from the system's own listing, `ps -U <uid> -o pid=,ppid=,rss=,etime=,time=,comm=` (`/bin/ps` on a Mac), and the machine's memory from `/usr/bin/vm_stat` and `/usr/sbin/sysctl -n vm.swapusage` on a Mac, where free to use is the free pages, the pages that hold files and the purgeable ones,
  which the system gives up without swapping ([ADR-0298](../../adr/runner-service.md)), or the free, the inactive and the speculative pages where the listing names no file-backed pages, and from `/proc/meminfo` on Linux, where it is `MemAvailable`;
  the cores, the load and the memory there is are the runtime's.
  The work of all the cores is what they spent at work against what they spent idle between two looks, read with no program run; it is `null` on the first look and where the times do not read.
  On Linux the first line of `/proc/stat` says it, all but idle and waiting for a disk being work; elsewhere, or where that file does not say it, the times the runtime keeps for each core, which leave out what a Linux kernel does for the network.
  Each program is run with no shell, with `LC_ALL=C`, within five seconds and a megabyte, and what it prints is read as text someone else wrote, 5,000 lines at the most, a line that does not read let go.
  On Windows nothing is run: the system's listing of one account's processes takes the better part of a minute there, so the account's figures are `null`, with the load and the swap, and the cores and the memory are the runtime's.
  An administrator reads the machines on the Agents page, under the accounts, where there is more than one or agent accounts share one, by one account of its system or by several:
  each once, a pane of its own, the runners that name it alike on the same system counted to one, by what any of them measured last ([ADR-0350](../../adr/runner-service.md)).
  A machine's head says its name, its system in the word people call it by (`Mac` for what a runner names `Darwin`, `Linux`, `Windows`, and anything else as the runner said it) with its cores, and at its end when it was measured.
  Under it the machine as a whole stands in one row, the work of its cores beside its memory as meters, one over the other on a phone, with the swap in a line under the memory only while any is in use; the load of the last minute is said on an account's page alone.
  Then its accounts of the system, a cell each, three in a row on a wide page and one on a phone, the one that holds the most memory first:
  the picture and the name of each agent account in it, which lead to that account's page, and at the cell's end its work as a share of the machine's cores and the memory it holds, as figures with no bar.
  The figures stand beside the name while its longest word has room there, and under it, at the end of their line still, where it has not, as on a narrow phone; a name breaks between its words, and inside one only where a line of its own is too short for it.
  A machine's name, and its system where people have no word for it, break where a line ends: a pane is never wider than the page.
  A cell's figures are of its own runner's last look, which is up to a look older than the one the machine's meters are of, since each runner looks at its own times.
  A cell's figure takes the tone of the machine's meter, the warning or the danger, only where its account uses more than half of what the machine has, of the cores for the work, of the memory for what it holds,
  and, where its look is older than the machine's, only where the machine's own figure still has room for it: what the machine uses, less what the accounts with newer looks use, is more than half of what it has too.
  For the memory more than half of the cell's own figure is enough, since what an account's processes share is in it once for each of them and costs the machine once, so that the accounts' figures add up to more than the machine's.
  So an account at rest is not marked for the work another does now, and one that holds a machine keeps its tone while the other accounts' runners look; one that let go of its memory since its look may keep the tone until its next.
  A figure a look gave none of, a first look's work or anything of an account on Windows, is left out and never said as none; an account whose runner is not heard from says that in the place of its figures.
  A look that fails says nothing but a line of the runner's log, and one whose figures are outside what the console takes is not said on, since a heartbeat is refused whole.
  The work done is the processor time the account's processes used since the look before, in hundredths of one core and no more than the machine has cores, so the first look says none ([ADR-0349](../../adr/runner-service.md)).
  It is counted from each listing to the next: what a process in both used since, all of what one that began since has used, and nothing of one listed for the first time that began before the listing before, which is counted from then on.
  No stretch between two listings counts for more than the machine's cores did from the beginning of the one listing to the end of the other, whoever's work that was, by the count the machine's own figure goes by;
  nor for more than they could do, which alone holds it where nothing says what they did.
  A Linux kernel counts its cores by its ticks, and one in a virtual machine misses some, so an account that does nearly all of its machine's work may read a little low there, by about a twentieth as measured.
  A process is the one that held its number before where it has run for longer than the time between, or says the same start in the system's own count.
  Between two looks the runner lists the account's processes again every two seconds, on a Mac that says their times every ten, for that count alone and with nothing else read, one listing at a time;
  it takes none while all the cores together did less than a quarter of one core's work since its timer last fired, which is read with no program run,
  and after a listing for which the system read more than 250 processes it lets its timer pass once for every 250 more, since a listing costs the machine by the processes read for it:
  measured on Linux, about 10 ms of one core where the machine has some fifty processes and 35 ms where it has five hundred and fifty, so about a hundredth of one core while the cores are at work and nothing while they rest.
  A listing that does not read at all, as where the system's `ps` knows neither form or does not answer in its time, is taken for the longest that is read: the next is tried twenty turns of the timer later, and not at every turn.
  On a Mac the listing is of the account's own processes (`ps -U`), and the timer goes by their number.
  The times are asked for with it, of the system's own function for them, `proc_pid_rusage`, which `/usr/bin/osascript -l JavaScript` calls for a script of the runner's that is handed the processes' numbers and prints what the system wrote:
  each process's own time, the time of the children it waited for after they ended, and when it started, in ticks whose length the machine is asked for too (`mach_timebase_info`; 125/3 ns on Apple's chips, 1 ns on Intel's).
  One reading of 82 processes took 29 ms of one core as measured on a Mac, about ten times a listing alone, and there are two as a rule, since the listing's own program is gone by then; it holds what ended since the one before: the next is taken at the fifth turn of the timer, or later where there are more than 1,250 processes.
  A process is asked before those it started, and where one was gone those that are there are asked again, four times at the most, so that a child is not said to be there beside a parent that was handed its whole time.
  One the system says nothing of is counted as one that ended: it is gone, or it runs as another account, as `sudo` does as root, and what it and its children use is counted when it ends, by whoever waited for it.
  An answer counts for nothing where it does not come in its time, does not read, does not say the runner itself, or says less than half of the time the listing said a moment before, as to a program made for Intel's chips on Apple's, which is told another length of a tick than it is handed.
  The work is counted from the listing alone then, every two seconds, and the times are asked for again at the next look where they were said the time before, and at the twelfth look after, an hour on, where they were not; nobody is told.
  On Linux it is of every process of the machine, each with the account it runs under (`ps -e` with `ruid`), which the system reads for the account's own listing too:
  the account's own processes are what is said of it, their number, their memory and those that last; one under another account that a process of the account's started, or that such a one started in turn, as what `sudo` runs, is followed for its work alone; nothing is kept or said of any other.
  So what one account starts under another, as with `sudo -u`, counts for the account that started it for as long as it stays under a process of that account's, and is the other account's own all the while.
  A runner whose account is root follows nothing, since every account's processes hang under root's first process: another account's work is not said there while it runs.
  It is counted in root's figure at its end where a process of root's waited for it, as for a login, a scheduled job or a service.
  Where the whole machine's listing is more than is read, the account's own is taken in its place.
  On Linux `/proc/<pid>/stat` of each of those processes is read too, one after another and a process's before those of what it started, for its own time to the hundredth of a second, the time of the children it waited for after they ended, and when it started.
  The file says its parent too, as it is by then, and the next count goes by that: the listing said it of a moment before, and a process whose parent ended is handed to one further up, as to its account's own first process.
  A process let into a container from outside it, as by `docker exec`, has no parent there, and what it leaves behind goes to the container's first process: that one is taken for the one above it, where it is listed.
  Nothing says there that it waited for a child itself, as a shell for the build it ran: where both ended in the same stretch, what the child had used before is taken off what the others were handed, and the stretch says less than was done.
  A Linux kernel's own process, `kthreadd`, has no parent either and is under nothing: none of the kernel's threads is looked for again with what is under the first process.
  A process whose file is gone by then was waited for: it is said as the listing had it and counted as one that ended.
  Who waited is its parent, or one further up where the parent had ended first.
  So once every file was read, every listed process above one that ended is read again, the highest first, which then holds its time; and all that is under one of those that was handed something since it was read before, or is gone itself by then, is looked for again, since any of it may be what ended, or what ended may have been its parent.
  What is found gone then is settled the same way, at most 64 files more in a listing; past those a process stands as it was last read, and the bound on a stretch holds what that may count twice.
  So a process that ends while a listing is taken is not counted as there beside one above it that was handed its whole time, whether its parent was still there or had ended before it.
  What ended between two listings is counted there through whoever waited for it: what the processes still there were handed since, less what the ended ones had used at the listing before, and one that nothing listed waited for is left out of both.
  Where such a one ended in the same stretch as its parent, nothing says that the parent did not wait for it: what it had used before is taken off what the others were handed, and the stretch says less than was done.
  Work under another account that is not followed, as on a Mac, on a machine that shows an account its own processes alone or under a runner of root's, is counted when it ends, up to what the cores did in that stretch.
  On a Mac a process whose parent ended before it is handed to the system's first process, and nobody of the account waits for it: what it used after it was last listed is not counted, nor anything of one that began and ended so between two listings.
  Nor is what a process had waited for since it was last listed where it became another program by `exec` after, as a shell does with the last of its commands: the system's count of it begins again there, by the kernel's sources.
  A process of the account's under one that runs as root, as a shell under `login` or what `sudo -u` runs, is counted while it runs and again when the one of root's ends, up to what the cores did in that stretch.
  On a Mac that does not say its processes' times that is so of every process: the time it used after it was last listed, that of its last two seconds as a rule and of more where the listing before was longer ago, and all of one that began and ended between two listings; nor is anything counted there of what runs under another account.
  A look whose listing fails says no work, and the count begins again with the next listing.
  A process lasts where it has run for more than a day, holds 64 MiB or more, is not the runner nor anything its tree started, and is not a program under `/System/`, `/usr/libexec/`, `/usr/sbin/`, `/sbin/` or `/Library/Apple/`.
  Its name is the last part of its program's path, printable ASCII, anything else a `?`.
  The agent is told once for a process, with the next message the runner hands it and under the runner's header, and nobody is woken for it:
  `A process of your OS account has run for more than a day outside your session: node (400 MB, 17 days). End it where you no longer use it; console agent me says what your account holds on this machine.`, or of several, the five largest named and how many more.
  The runner ends nothing.
  A process is the one told where its number is the same and its start within two minutes; it counts as told once the product took the message, and the latest 64 are kept with the runner's state, so that a runner started again says none twice.

## How the account writes at a team's chat

- **The runner says how the account writes at a team's chat, once in a conversation** ([ADR-0248](../../adr/messenger.md)).
  Ahead of the first wake from a messenger it hands over in a conversation of the agent's, whichever wake source raised it and whether or not it asks anything now, the runner says under its own header one line that names no messenger (`AT_A_CHAT`, 702 characters, held to 720 by a test):

  ```
  [console k3f9a2 · runner]
  At a team's chat, said once in a conversation: write for whoever looks in later. A piece of work or a turn of it is a post of its own, and the talk on it goes in that post's thread; another topic gets a post of its own; a direct conversation is answered in itself, not in a thread. Leave a reaction where it says enough. A message is as long as its matter needs, not padded, and links what the board or a page holds. Show work that has a look: its pictures go with the post, several where they help. Name only whoever is needed now: a name calls at once. Yours to judge, after a supervisor's word and your organization's rules: references/at-a-teams-chat.md of the skill running-an-agent says the rest.
  ```

  It keeps the moment once the message was handed over (`chat`), and says the line again only where the conversation began after that moment, as a wake source counts what it brought: after a reset, with a new day or week where the account's settings say so, and where the product put the conversation in fewer words.
  A session that hears nothing from a messenger reads none of it, a runner started after says nothing twice, no turn is begun for it, and an account set up before is told with its next wake from a messenger.
  The page the line names is `references/at-a-teams-chat.md` of the skill `running-an-agent`.

## How the account takes people outside its organization

- **The runner says how the account takes people outside, once in a conversation** ([ADR-0373](../../adr/agent-conduct.md)).
  Ahead of the first wake one of them raised, or that hands over or gathers what one wrote, the runner says one line more, under its own header and after the one on a team's chat (`WITH_OUTSIDERS`, 320 characters, as many as a test holds it to):

  ```
  [console k3f9a2 · runner]
  Someone here is outside your console. How your team works is not for them, in outline or as advice, unless your manager says. Small talk is welcome for a handful of turns; then say warmly you go back to work: more gets a reaction or nothing, a question or trouble a line. Your manager hears a matter once, not each time.
  ```

  What is not told is how the organization works: who reviews what, how a release goes out, nor as advice for anybody; a manager's word opens it.
  What its product does and what is published of it, its news and its known problems too, is told to whoever asks, and a member's asking and a supervisor's word are what they were.
  The words say of them that they are outside the agent's console, and no more: at Discord a colleague whose account no plugin linked is told from no visitor.
  A wake is such a one where its source says so of who wrote: at Slack of a guest of the agent's own workspace and of somebody of another one, at Discord of a person the console knows nobody for, and in a hand-over of one the account takes so by its word of everyone the console can say nothing of.
  The source says it with the line and not in it ([`outside`](wake-sources.md)), by the one answer the line itself is written from: neither the wording of a line nor a word of a message decides it.
  Where the console was told nothing of who wrote, or Slack was not asked or did not say, nobody is said to be outside.
  Of a message said there before the one that woke, which is information, the source does not say it: a member who asks in a channel where a visitor wrote is a member's asking.
  At either it says so of a member of another console the account is a member of, who is a guest of its own organization whatever they are there ([other-consoles.md](other-consoles.md)).
  A member, a full member of the agent's own Slack workspace and an app are nobody outside.
  The runner knows it of the wakes it raised itself, the latest thousand, by the number the console gave each: of one that a runner before it raised it knows nothing, and says the line with the next.
  The moment is kept (`outside`) and the line said again as the one on a team's chat is, so an account no outsider writes to reads none of it.
  It names no page: the rest is in `references/woken-from-a-messenger.md` of the skill `running-an-agent`, which every other line on a wake leads to.
