---
"@skillcdn/console": patch
---

An agent account's runner says the work its account's processes really did, the `cpu` of `load.account` and the "CPU" of `console agent <handle>` and of the account's page: it read near none for an account whose agent kept the machine's cores at work with commands that begin and end within seconds, since only what ran at two looks five minutes apart was counted.
Between two looks the runner now lists its account's processes every two seconds, while the cores are at work, and counts from each listing to the next, what began since with it.
On Linux what ended between two listings is counted too, read from the system's own count of what each process's ended children used, and what the account's processes started under another account, as through `sudo`, is counted while it runs: the listing there is of the whole machine (`ps -e` with each process's `ruid`), read for the account's own processes and for those alone.
A runner whose OS account is root follows nothing, since every account's processes hang under root's first process: another account's work is in root's figure at its end alone, where a process of root's waited for it, as for a login.
`console agent setup` says in a line, without stopping, where the OS account it runs in is root: an agent is given one of its own.
On Linux what the cores did is read from the system's own count, for `load.machine.cpu` as well, which read too low where the kernel worked for the network: the runtime's count leaves that out.
A process that ends while a listing is taken is counted once, its parent still there or ended before it: each process's parent is read from its own file, and every listed process above one that ended is read again; in a container the first process is taken for the one above a session let in from outside, which has no parent there.
No stretch between two listings counts for more than the machine's cores did in it, or could do where nothing says what they did, so work that is only seen at its end, as under another account on a machine that hides other accounts' processes, never reads as more than that.
On a Mac what ended between two listings is counted too: with each listing, every ten seconds there, the runner asks the system's own `proc_pid_rusage` for each process's time, its ended children's and its start, through `/usr/bin/osascript`, which every Mac has; what runs under another account, as through `sudo`, is counted when it ends.
Where that does not answer, the runner goes on with a listing every two seconds and asks again at the next look, and an hour later where it did not answer twice in a row: the time a process used after it was last listed is not counted then, nor anything of one that began and ended between two listings.
In either case what a process used after it was last listed is not counted where its parent had ended before it: nobody of the account waits for it there.
On Windows nothing is said of an account's processes, as before.
A listing costs the machine by the processes the system reads for it, about a twentieth of a millisecond of one core each as measured on Linux: after one of more than 250 processes the runner lets its timer pass once for every 250 more, and after one that did not read at all, as where the system's `ps` knows neither form, for nineteen turns.

For a host of one's own: `LoadMachine` of `@skillcdn/console/runner` takes `every(ms, run)`, optional, which runs `run` again and again without keeping the process alive; a host that gives none has its account's work counted from look to look alone.
Its `times` is asked at the beginning and at the end of each listing, and an account is said to do no more work than it says: `busy` is all that is not idle, on Linux the first line of `/proc/stat` and not the runtime's `cpus()`; one that answers `undefined` has its account's work held to what the cores could do.
Its `run` is asked for `/usr/bin/osascript` on a Mac as well, whose answer is read within a megabyte; one that answers `undefined` has the account counted by the listing alone.
Its `read` is asked for one file at a time on Linux, a few hundred in a listing: one that answers at once, as `readFileSync` does of the system's own files, costs the machine a fraction of one that hands each read to a thread.
