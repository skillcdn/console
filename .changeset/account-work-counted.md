---
"@skillcdn/console": patch
---

An agent account's runner says the work its account's processes really did, the `cpu` of `load.account` and the "CPU" of `console agent <handle>` and of the account's page: it read near none for an account whose agent kept the machine's cores at work with commands that begin and end within seconds, since only what ran at two looks five minutes apart was counted.
Between two looks the runner now lists its account's processes every two seconds, while the cores are at work, and counts from each listing to the next, what began since with it.
On Linux what ended between two listings is counted too, read from the system's own count of what each process's ended children used.
On a Mac nothing says that: what a process used after it was last listed is not counted, two seconds at the most for each that ended, and nothing of one that began and ended between two listings.
On Windows nothing is said of an account's processes, as before.

For a host of one's own: `LoadMachine` of `@skillcdn/console/runner` takes `every(ms, run)`, optional, which runs `run` again and again without keeping the process alive; a host that gives none has its account's work counted from look to look alone.
