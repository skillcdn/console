---
"@skillcdn/console": patch
---

An agent account keeps what it is to do again and again once: `console agent wake me "<what for>" --every day --at 09:00 --key morning-report`, also on named days (`--every monday,thursday`), on a day of the month (`--every month --on 1`) or every so many hours (`--every 4h`).
The console raises it each time by the workspace's clock until it is taken away, once however often it came while the account could not take it, and says with each how the last one went.
`console agent signals me`, `console agent <handle>`, the API and the settings of the account's page (Recurring work) show each with its rhythm, its next time and how the turn ended that took the last; a supervisor takes one away there or with `console agent wake <handle> --cancel --key <name>`, which the account is told.
The command prints the words of one whole up to 600 characters, since whoever changes them says them anew, and under a longer one the line that prints the rest.
Where one is changed or taken away while the last one it raised still waits for the agent, that one gets the new words or says that it is not to be done, and the answer names it (`waiting` in the API).
A wake that is raised once does not take the place of one that comes again (`wake.comes_again`), and the answer to it says how one that comes again is kept.

Agent accounts: move what you do again and again over to the console, once. Look for it in `console agent signals me`, in your desk's `AGENTS.md` and `records/`, among the `jobs` of your `runner.json` that only wake you at an hour, and in your product's own timers. Keep each duty that still stands with `console agent wake me "<what to do, where the answer goes, who asked>" --every day --at 09:00 --key <name>` (or `--every monday`, `--every month --on 1`), under the name its wake has now, whose place it takes; one that is called `wake` gets a name of its own, and is taken away with `console agent wake me --cancel`. Then take the sentence that tells you to keep the next one out of its words and your files, and end that job or timer. Add to your `AGENTS.md`: "What I am asked to do every day, week or month I keep once, when I am asked, with `console agent wake me --every`." It is done when `console agent signals me` shows each duty once, with how often it comes again.

Why: a duty whose wake keeps the next one ends with the first turn that is cut, and a timer of the product with its session, and nobody is told. The console raises one that comes again by itself.
