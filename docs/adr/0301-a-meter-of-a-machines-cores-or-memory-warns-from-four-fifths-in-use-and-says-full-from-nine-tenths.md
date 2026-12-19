# ADR-0301: A meter of a machine's cores or memory warns from four fifths in use and says full from nine tenths

- Status: Accepted
- Date: 2026-12-20
- Amends point 11 of [ADR-0298](0298-an-accounts-page-says-what-its-machine-uses-in-two-parts-the-whole-machine-and-the-accounts-share-and-a-runner-measures-the-work-of-all-the-cores.md), under which no meter of the section took a tone. Its other points stand.

## Context

The section `CPU and memory` of an account's page draws four meters, the processor and the memory of the whole machine and of the account, each in the accent whatever it says. A person who opens the page to see whether a machine is near its end has to read every figure to know: a bar at 95% looks as a bar at 20% does, only longer. The meter the page draws already has a warning tone and a danger tone, which an account's allowance takes near its end and at it. The record that drew the section left them out, on the ground that the console knows no share that is too much; whoever reviewed the page asked for them, at shares that fit.

## Decision

1. **A meter of the section warns from 80 hundredths in use of what the machine has, and says full from 90** (`MACHINE_USE_NEAR`, `MACHINE_USE_FULL`): the meter's warning tone and its danger tone (`machineUseTone`). Under 80 it is drawn in the accent, as before.
2. **One pair of shares for the processor and for the memory.** The memory in use is what there is less what is free to use, so that above four fifths a system has begun to press on what is left, to compress or to swap; the cores' work is an average between two looks five minutes apart, so that four fifths of all of them is a machine that has been busy for that long, and not a moment's.
3. **The same for the whole machine and for the account's share.** Each is drawn against what the machine has. A bar of the account's in a tone says that this account alone fills the machine that far; the machine's in a tone over an account's in none says that it is another's work.
4. **The share is read in whole hundredths,** as the figure beside the bar says it: two meters that say `80%` take one colour.
5. **A tone is a bar's.** Whoever is not answered the machine's part reads the account's figures in words with no bar (ADR-0298, point 8), and so in no tone. The line of the swap in use and the load takes none either: both are a share of nothing.
6. **The colour stands beside a figure and never in its place.** What the bar says is said in the figure at the row's end; the tone adds no word.
7. **Nothing more is raised.** No event, no notification and no wake says that a machine is near its end (ADR-0293 stands in that), and the command's lines are as they were.
8. **No part is added and none changed.** The tones are the meter's own.

## Consequences

- **A machine near its end is seen before it is read,** and whose work fills it by which of the two parts turned.
- **A machine at work turns a bar.** A build that fills the cores for five minutes is drawn in the danger tone until the next look. It says how full the machine is and not that something is at fault; the section's head says when it was measured.
- **The shares are constants of the package,** the same on every console. A deployment that wants others is another decision.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)):** nothing. An agent reads the command's lines, which did not change.
- **Seen and not seen.** Seen: the section in a browser, wide and at a phone's width, in English and Korean, with values written into a preview's database, in the accent, the warning tone and the danger tone. Not seen: a real runner's values in a tone.
- **Rejected: a pair of shares for each measure.** Two pairs are four numbers to remember, and what tells the processor's from the memory's is said in point 2 by what each measures, not by another number.
- **Rejected: a tone from the swap or the load.** Neither is a share of anything the page draws, and what swap in use means depends on the system.
- **Rejected: a setting.** The second deployment that asks for other shares has not appeared.
