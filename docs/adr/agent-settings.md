# Decisions: an agent account's settings

How an agent account runs, kept by the console: which keys, whose word each is, how a runner takes them, and how a desk written before hands its own over.
The account as a member is in [agent-accounts.md](agent-accounts.md), the runner and its `runner.json` in [runner.md](runner.md), the secret store in [agent-secrets.md](agent-secrets.md).

## ADR-0385: An agent account's settings are the console's, and `runner.json` keeps what is of the machine

The console keeps how an agent account runs, one bounded document an account: its driver, wake sources, conversation, the secrets a session is handed, status, what gathering and outsiders cost, where a product away works, and where its runner is.
The desk's `runner.json` keeps what is of one machine: the product's command, the permission mode, the browser, autosave, jobs.
The account changes its own as its supervisors may; `secrets` is the account's alone, `gather`, `runs` and `costs` (ADR-0374) its supervisors' alone, and no rule reads the member's kind (ADR-0180).
A runner asks for them at its start and takes a change by the count its heartbeat is answered, between two turns (ADR-0144); while they cannot be read it runs by what it last read.
A later release's word is left out alone, named and kept as it stands; a product is never guessed, and a running runner takes no change to one that does not answer on its machine.
`console agent setup --driver` is a wish for the account, and changes what the console keeps.
A desk written before hands its file's keys over once, each filling what the console holds no word of; from then on no file is read for them.
Why: an account with no machine has no file, a supervisor reaches no file on a machine, and two machines of one account would say two things.
Rejected: every key moved, a supervisor then naming a command on a machine they do not keep; the file winning where both speak; a signal that carries a change, a line of the record; a supervisor's word over `secrets`, which is code run in the account's session; a column a key.
An account whose runner is the deployment's is served by the role `runner` (ADR-0380), and a machine's runner then stands back and leaves it what it keeps (ADR-0392).
Spec: [runner/settings.md](../specs/runner/settings.md), "An agent account's settings"; [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`".
