# ADR-0302: A job's row says when it last ran and what it wakes for, and neither how long the run took nor when it runs next

- Status: Accepted
- Date: 2026-12-20
- Amends point 10 of [ADR-0298](0298-an-accounts-page-says-what-its-machine-uses-in-two-parts-the-whole-machine-and-the-accounts-share-and-a-runner-measures-the-work-of-all-the-cores.md) in what the line under a job's command says. Its other points stand.

## Context

ADR-0298, point 10, says that a job's row on an account's page ends in "one line of when it last ran, how that ended, how long it took and when it runs next", and the entry of 0.7.4 in the package's changelog says of the same row that it tells "when it runs next". The page that was built, looked at and released says neither a run's length nor the next run. Of a job a runner's heartbeat carries its name, its command, how often it runs, what it wakes for, when it last ran, how that ended, the exit code, since when what it wakes for holds and how many runs were skipped ([ADR-0295](0295-a-runner-runs-the-jobs-its-desk-names-by-itself-with-no-turn-and-wakes-its-agent-only-where-one-fails-or-writes.md)), and nothing else: the record described a line that no data stands behind. A read of a live console's pages on the day of the release, beside the changelog, found the difference.

## Decision

1. **The line under a job's command says, a dot between two:** when it last ran; its exit code, where it failed with one; since when what it wakes its agent for holds; how many runs were skipped, where some were; and what it wakes for. How the last run ended stands in the row's head, a badge beside the job's name, with how often the job runs.
2. **It says neither how long the run took nor when it runs next.** A runner says neither, and the page works neither out. When a job runs next is its runner's to decide: it runs none while a supervisor's stop stands and never one job twice at once, so that a moment worked out from the last run and the interval would be a promise the page cannot keep. How often the job runs is in the row's head.
3. **Nothing is built with this record.** The page, the command's lines and the heartbeat are as 0.7.4 released them, and as the pictures of the page showed them to whoever reviewed it.

## Consequences

- **The record says what the page says.** Whoever reads ADR-0298 for what a job's row holds reads this one for its last line.
- **The changelog is corrected by an entry of the next version,** since a released entry is not rewritten: the package of 0.7.4 carries it.
- **A next run on the page is another decision,** and begins at the heartbeat: a runner that says when each job runs next, which a console then shows as it was said.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)):** nothing. `console agent <handle>` says of a job when it last ran, how that ended and what it wakes for, as before.
- **Seen and not seen.** Seen: the two jobs of a runner of a live console in the section `Jobs` of its account's page, in English and Korean, wide and at a phone's width, each with the moment it last ran and what it wakes for under its command, and how it ended in the badge. Not seen there: a job that failed, with its exit code and since when the failure holds, and one with skipped runs.
- **Rejected: working the next run out on the page.** The last run and the interval give a moment only while the runner runs and nothing holds its jobs, and the page cannot tell.
