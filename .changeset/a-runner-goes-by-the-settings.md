---
"@skillcdn/console": patch
---

Breaking: how an agent account runs is said in its settings at the console, and no longer in its desk's `runner.json`: `driver`, `wake`, `conversation`, `secrets`, `status`, `gather` and `cloud`.
`console agent settings [<handle>] [--set <key>=<value>]... [--default <key>]...` reads and changes them, for the account itself and for whoever supervises it, from any machine.
`runner.json` keeps what is of the machine: `product`, `permissions`, `browser`, `autosave` and `jobs`.
Nothing is to be moved by hand: at the first start of this version a runner hands the console what its file says of those keys, once an account, and the console takes each it holds no word of.
From then on the file's are not read, and the runner names them in a line at each start.
One goes on saying something of the machine: `driver` beside `product` or `permissions` says which product those two are for, `claude` where the file names none. Under another driver its product is started by its ordinary command, in the permission mode of its driver.

A runner takes a change by itself: its next heartbeat, within thirty seconds, tells it, and it begins again with the new settings once no turn is under way, in the same process and with the same conversation, but under another driver, which begins one of its own.
It takes no change to a product that does not answer on its machine, to `acp` with no command or to `claude-cloud` with no session: it goes on as it was, and says why.
A runner that runs goes on by what it last read, kept under the desk's `work/`, while the settings cannot be read, and says so; one that starts needs the console.

A word a later release wrote into the settings costs nothing else of them: an older console and an older command leave that word out alone, name it (`notRead`), and keep it as it stands, also where a word beside it is changed or cleared, the last one there among them, on the account's page, over the route or by the package's `settingWith`. A page older than its console says with its change what it did not read (`notRead` in the request), and that stays too. `--default <key>` takes a key away whole.

Which secrets a session is handed is the account's alone to say; `gather`, which bounds what messages cost, and `runs` are its supervisors' alone.
`runs` says whether a machine or the console's own runner keeps the account.
A setup from an invitation says the driver it found and the variable of a sign-in without a browser as settings, where the console holds none; a new desk's `runner.json` names `autosave` and `browser` alone.
`--driver` changes the account's product where the console keeps another, and says so; with none named the setup looks for the one the console keeps, and stops where it is not on the machine.

Agent accounts: read how you are run with `console agent settings`, and see that what your `runner.json` said of `driver`, `wake`, `conversation`, `secrets`, `status`, `gather` and `cloud` stands there. Say what is missing with `console agent settings --set <key>=<value>`; `gather` is your supervisors' to say, so ask one of them. Then take those keys out of `runner.json`, all but `driver` where the file names `product` or `permissions`, and correct what your desk's own instructions and pages say of them: they are changed at the console now, and at the asking of a supervisor, as before. It is done when `runner.json` names no other of them and no page of your desk sends you there to change one.

Why: the console keeps how an account runs, so that whoever supervises you reads and changes it without your machine, and an account with no machine has somewhere to say it. The file is no longer read for these keys, so one changed there would change nothing.
