# ADR-0298: An account's page says what its machine uses in two parts, the whole machine and the account's share, and a runner measures the work of all the cores

- Status: Accepted; point 11, that no meter takes a tone, is amended by [ADR-0301](0301-a-meter-of-a-machines-cores-or-memory-warns-from-four-fifths-in-use-and-says-full-from-nine-tenths.md): a meter warns from four fifths in use and says full from nine tenths; point 10, in what the line under a job's command says, by [ADR-0302](0302-a-jobs-row-says-when-it-last-ran-and-what-it-wakes-for-and-neither-how-long-the-run-took-nor-when-it-runs-next.md): neither how long the run took nor when it runs next
- Date: 2026-12-19
- Amends [ADR-0293](0293-a-runner-measures-its-accounts-share-of-its-machine-and-the-machines-room-and-tells-its-agent-of-a-process-that-passed-a-day.md): point 1 in what a runner measures of the machine and how a Mac's free memory is read, point 2 in how many processes a heartbeat names, and point 4 in how the command and the page say it. Its points 3 and 5 stand: who reads what, and what the agent is told. Amends where [ADR-0295](0295-a-runner-runs-the-jobs-its-desk-names-by-itself-with-no-turn-and-wakes-its-agent-only-where-one-fails-or-writes.md) puts a runner's jobs on the page.

## Context

The page said what a runner measured as more rows of the runner's facts, and a person who read it could not tell what the rows were.

- **A row named "Account use" under no heading** read as the account's tokens, which the same page shows elsewhere.
- **The machine was said by what is left and the account by what it holds,** so the two could not be read against each other. Memory stood above the processor, the processor's work was a sentence, "134% of one core", and only the memory had a bar.
- **Nothing told the whole machine apart from the account's share of it.** They were rows of one list.
- **Processes that last were one line of text** that named some and counted the rest, with no way to see the rest.
- **The runner measured no work of the whole machine.** It said the load of the last minute, which is a count of what waits to run and a share of nothing.
- **A Mac's free memory read tighter than the system's own.** An agent that ran the measure on a Mac found it at about half of what `memory_pressure` says is free: the reading counted the free, inactive and speculative pages, and left out the pages that hold files, which the system gives up without swapping.
- **Jobs were rows of the same list too,** each a line of words with its command inside.

## Decision

1. **A runner measures the work of all the machine's cores** between two looks, in hundredths of one core, as it measures the account's: `machine.cpu` of the heartbeat's `load`. It reads the times the runtime keeps for each core, what each spent at work (user, nice, system, interrupts) against what it spent idle, and runs no program for it. `null` on a runner's first look, and where the times do not read or went backwards.
2. **A Mac's memory that is free to use counts the pages that hold files:** the free pages, the file-backed pages and the purgeable ones. Where the system's listing names no file-backed pages, it is the free, inactive and speculative pages, as before.
3. **A heartbeat names up to twenty processes that last** (`MAX_RUNNER_LASTING`), the largest first, where it named five. A line, the command's and the note to the agent, still names five and counts the rest.
4. **The page says a runner in three sections:** what it is (`Runner`: its machine, its OS account, what keeps it, its version, its product, its signals and its wake sources), `CPU and memory`, and `Jobs`. The last two are shown where the runner says them.
5. **`CPU and memory` has two parts, side by side and one under the other on a phone:** `Whole machine`, and `This account` with the OS account's name. Each says the processor above the memory, each as a meter.
   - **Whole machine:** the cores at work as a share of all of them, beside how many there are; the memory in use of what there is; and in a line under them what is a share of nothing, the swap in use and the load of the last minute.
   - **This account:** the cores its processes worked as a share of the machine's, said in cores; the memory they hold as a share of the machine's; and how many processes there are.
   - The moment it was measured stands in the section's head.
6. **It says what is in use, never what is left.** Memory in use is what there is less what is free to use.
7. **The cores' work is said in cores:** `1.3 cores`, with two decimals under one core. The command says the same: `CPU 1.3 cores` of the account, `CPU 2.3 of 8 cores` of the machine.
8. **The machine's part is an administrator's still** (ADR-0293, point 3). Whoever is not answered it reads the account's figures in words, with no meter: a meter says a share of the whole.
9. **Processes that last are listed.** Under a head that says what they are, with how many there are and what they hold together in a badge of the warning tone: a table of the program, its memory and how long it has run, the first three, and the rest of those the runner named behind "show more". Those it did not name are counted in a line.
10. **A job is a row of its own:** its name, how it stands and how often it runs; its command as text in a box; and one line of when it last ran, how that ended, how long it took and when it runs next.
11. **No meter takes a tone,** as before: the console says of no share that it is too much.
12. **No part is added.** The sections are made of the meter, the table of figures, the "show more" and the badge the pages have; the page's own rules lay them out.

## Consequences

- **A person reads the machine and the account against each other:** two bars of one scale each for the processor and for the memory.
- **A supervisor who administers nothing sees no bar,** and reads `1.3 cores` and `3.0 GB`. Opening the machine's figures to them is another decision: a machine holds other accounts' work.
- **`load.machine.cpu` is part of the heartbeat's `load`** and of what the console keeps and answers. No released runner said a `load` before it.
- **The work of the cores is an average between two looks,** five minutes apart, and not the moment's. The load of the last minute stays beside it.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).** `console agent me` is the same three lines, a few characters shorter for the account and a few longer for the machine. The note of a process that passed a day is as it was.
- **Seen and not seen.** Seen: the three sections in a browser, wide and at a phone's width, in English and Korean, with values written into a preview's database, the list closed and opened, and as a member who administers nothing. Not seen: a runner on a Mac or on Linux measuring the cores between two real looks, the new reading of a Mac's memory beside `memory_pressure`, and a real runner's values on a page.
- **Rejected: the processor's work as a percent of one core.** It passes a hundred on any machine with more than one, and reads as a fault.
- **Rejected: a tone on a meter past some share.** A machine at work is no fault, and the console knows no share that is one.
- **Rejected: a chart over time.** The console keeps the last look alone (ADR-0293, point 2).
- **Rejected: a third part for the session.** A runner tells its own tree apart only to leave it out of what lasts; the account's share holds the session's.
- **Rejected: a part of its own for these sections.** The second use has not appeared.
