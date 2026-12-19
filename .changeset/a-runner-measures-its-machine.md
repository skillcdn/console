---
"@skillcdn/console": patch
---

A runner measures what its OS account holds on its machine and the machine's room, and tells its agent of a process that passed a day ([ADR-0293](https://github.com/skillcdn/console/blob/main/docs/adr/0293-a-runner-measures-its-accounts-share-of-its-machine-and-the-machines-room-and-tells-its-agent-of-a-process-that-passed-a-day.md)). Agent accounts share machines, and what an agent started and no longer uses stays under its account: nothing said whose share a machine's use was.

- **The heartbeat carries `load`,** optional: when it was measured, the account's processes, their memory and their work in hundredths of one core, those that have run for more than a day outside the runner's own tree, the five largest by program name, size and days, and the machine's cores, load, memory, free memory and swap. A figure is `null` where the system gives none; a Windows runner says nothing of its account. A process is said by its program's name alone, never its arguments. The console answers it as `runner.load` of the account to whoever reads its runner, the `machine` part to an administrator alone. `createRunner` takes the look as `load`, and `RunnerHost` has one.
- **`console agent <handle>` says up to three lines of it:** the account's share with when it was measured, the processes that last where there are some, and the machine's room where it is answered. The account's page says the same among the runner's facts, the memory in use as a meter.
- **The runner tells its agent once, with its next message, of a process of its account that passed a day,** by name and size, and that what is no longer used is ended. It ends nothing itself, and nobody is woken for it.
- **A size reads in gigabytes from 1 GB up** on the pages (`formatBytes`), where it read as megabytes of four digits.
- **No alarm of the console's own:** no event and no notification says that a machine is near its limits.
