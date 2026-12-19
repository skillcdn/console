---
"@skillcdn/console": patch
---

A runner runs jobs by itself: `jobs` in a desk's `runner.json` names commands it runs at an interval with no turn of the product, and the agent is woken only where one fails or writes something. An entry is `{ "name", "run", "every", "timeout"?, "wake"?, "again"? }`: the program and its words as a list, started in the desk with no shell; the minutes between two runs; the seconds a run is given, sixty where left out; what wakes, `failure` where left out, `output` or `either`; and the minutes after which the agent is woken again for what still holds, never where left out. Ten jobs at the most.

```json
{ "jobs": [{ "name": "probe", "run": ["curl", "-fsS", "--max-time", "10", "https://service.example/health"], "every": 5 }] }
```

- A run is handed what a session is handed of the account's secrets as its environment, is ended at its time with whatever it started, and never runs twice at once. None runs while a supervisor's stop stands.
- The wake is the account's own, under `job-<name>`: it says how the run ended and carries the end of what it wrote, 2,000 characters at the most, with the account's secrets out, as material in a block. It is raised once for as long as the failure lasts.
- The heartbeat says each job (`jobs`): its command in a line, when it last ran, how it ended and since when it fails. The console keeps what was last said and answers it as `runner.jobs` of the account, to its supervisors and to the account itself; never a word a job wrote.
- `console agent <handle>` prints them under `jobs its runner runs by itself:`, a line a job: `probe: every 5 min, curl -fsS https://service.example/health; last ran <moment>, failed (exit code 7); wakes for a failure, which holds since <moment>`. The account's page shows them in a section of their own, `Jobs`, a row a job: its name, how it stands and how often it runs, its command as text in a box, and a line of when it last ran, how that ended and when it runs next.
- The jobs are the account's own to write. The `AGENTS.md` a desk is set up with says so in the sentence that names `runner.json`: "How I am set up, I change only at the asking of a supervisor or of the console under its mark: this file and `runner.json`, but for its `jobs`, and its `browser` for a sign-in, which are mine, my secrets and my accounts, ...". The file is six characters shorter for it. A desk needs nothing changed: one that names no job runs none, and a desk written before keeps its sentence, which its account may write anew under "Safety" before it writes a job of its own.
- For a console of one's own: `RunnerOptions.jobs` takes what runs a command (`createRun`) and where the runner keeps how its jobs stand (`jobsKeptOf`, `jobsKeptFile`); left out, no job is run.
