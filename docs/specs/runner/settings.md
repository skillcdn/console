# An agent account's settings

A page of [the runner's specification](../runner.md).

How an agent account runs is kept by the console ([ADR-0385](../../adr/agent-settings.md)), one small document an account, for an account on a machine and for one with none alike.
The account reads them and so do its supervisors; its runner works by them, on whichever machine it is.
They name things and hold no secret.
What is of one machine, where the product's command is, its permission mode, the browser, the jobs, stays in the desk's [`runner.json`](runner-json.md).

```json
{
  "driver": "claude",
  "wake": ["console", "slack"],
  "conversation": "continuous",
  "secrets": { "env": { "GIT_TOKEN": "git.token" }, "files": { ".netrc": "netrc" } },
  "gather": { "every": 30 }
}
```

Every key may be left out, which is its default, and that is how an account's settings begin: none is kept until one is said.
A key, or a word under one, that the console does not know is refused whole (`request.invalid`), so that a mistyped name is said and never dropped; as JSON they are 32 KB at the most (`agent.settings_too_large`).

What is kept may hold a word of a later release: the console was put back a release, or a command is older than its console.
Such a word costs the account nothing else of what it is.
They are read word by word: a key that release does not know, or whose value it does not take, or such a word under a key, is left out alone, as at its default, and every other counts.
It is never hidden: the answer names it (`notRead`), a key or a word under one by its path and never its value, and the command, the account's page and the runner's log each say so in a line.
A change is written onto what is kept as it stands: the keys it names, and nothing of the rest, a word under a key that is changed among it, so that the later release finds each word of its own again.
A word is taken away in the same way: a field cleared on the account's page, or one word put back with the command (`--default gather.every`), takes that word alone.
A page that is older than its console, left open or built on an older package, says with its change what it did not read, and that stays too, though the console knows it.
A group such as `gather`, its `outsiders`, `cloud`, a part of `status` or of `secrets` goes only when nothing is left in it, read or not.
Putting a key back to its default, `--default <key>` or `null` over the route, is the one thing that takes the whole of it away, read or not.
`console agent settings` ends with a line for each of the two where it is so, what is not read and a desk's file that still counts ([A desk written before 0.9](#a-desk-written-before-09)).
It sends a key whole, as it read it, so it changes no single word under a key of which it left something out: it says which, and takes the key said whole, or put back.
A driver is the one word that is not left out so: a product is never guessed ([How a runner takes them](#how-a-runner-takes-them)).

## The keys

- `driver`: the product's driver, `claude` where none is named, `codex` for Codex, `acp` for a product that speaks the Agent Client Protocol, and `codex-cloud` and `claude-cloud` for Codex and Claude Code at work on their providers' machines.
  Those two ship outside what 0.9 promises to keep ([the `codex-cloud` driver](the-codex-cloud-driver.md), [the `claude-cloud` driver](the-claude-cloud-driver.md)).
  Which command the product is started as on a machine is that machine's: `product` in its [`runner.json`](runner-json.md).
- `wake`: the wake sources beside the console's own, `slack` and `discord` ([Wake sources](wake-sources.md)).
  Ten at the most, each named once the account has what the source needs ([Wake sources](wake-sources.md)).
- `conversation`: `continuous`, or `daily` or `weekly` to begin a new conversation with that briefing when the session is idle then.
  Whatever it says, the agent begins one itself where its work has a break ([An account's own reset](an-accounts-own-reset.md)).
  Under a driver that begins no conversation from here, `claude-cloud`, neither begins one: the session `cloud.session` names goes on, and the agent is told so.
- `secrets`: which secrets of the account's store the runner hands a session, as environment variables and as files of mode 600 under the desk's ignored `work/`, written at the session's start and removed at its end, or at once where the session does not begin.
  A variable's name is a variable's, a file's path stays under `work/`, and a secret's name is one the store could hold; a name that is none of these is refused.
  A session has two variables more, whatever `secrets` says: `CONSOLE_DEFAULT_URL` and `CONSOLE_DEFAULT_ACCOUNT`, the runner's own console and the account's login there, by which a command typed in it goes there and not to the default login of the machine ([cli/signing-in.md](../cli/signing-in.md)); not under a driver whose product works on another machine.
  Whatever they name, the runner reads every value of the store, when a session starts and when the store says one changed, to take them out of what it reports.
  Fifty variables and fifty files at the most.
- `cloud`: where a product works that works on a machine the runner cannot reach ([A desk away](a-desk-away.md)), for a driver of such a product, as `{ "environment": "...", "session": "...", "repository": "owner/name" }`, each key left out where nothing is to be said.
  `environment` is the id the provider gives the environment the account's work begins in, whole: at Codex two ids with a `~` between them, which stand as `configId` in the address of the environment's own page and nowhere else.
  `session` is a conversation there for the account's to begin from, and `repository` the repository the desk is checked out from there, for a driver that is told one.
  Under the `codex-cloud` driver the runner goes on with the `session` named while it keeps no conversation of its own: a reset, a supervisor's or the account's own, or a new day or week under `conversation`, begins a new thread in the same environment, and the runner goes on with that one.
  A new day or week leaves the `session` named only where a conversation was kept or had been let go: the first signal of an account may be the day's, and goes to it.
  Naming another `session` than before is an act: the account goes there as its runner takes the settings, once, and the conversation it was in is let go of ([ADR-0392](../../adr/runner-service.md)).
  A reset after that begins a new thread and does not go back; to go back to the one named, take the name away and say it again.
  Naming another `environment` is one too: a conversation stays in the environment it began in, so the next one begins in the environment named, once, and the record says why (`conversation_anew`, `by`: `environment`). Until then the one there was is kept, and the account goes on in it where its own environment is named again.
  One that is only changed and published again has the same id: whether an open conversation takes up what is new is the product's, and not known here, so a supervisor's reset begins one that surely has it.
  Where the runner goes on with another conversation than the one named, the record says so once for each conversation it goes on with, for as long as the runner runs (`session_not_used`), with the one in use and since when.
  A new thread begins in the `environment` named and in no other machine: with none named the driver begins nothing, and says so ([the driver](the-codex-cloud-driver.md#a-call-a-turn)).
  The first two are one word each, of letters, digits, dots, hyphens and underscores, 100 characters at the most, an `environment` with a tilde in it too and up to 200; each is handed to the product's command as one word, and a key the console does not know is refused.
  None of them is a secret, and none is a credential of the provider's.
  `session` may also be the address of a session at the product's page, `https://claude.ai/code/<id>`, as a person copies it there, of which a driver hands its command the id alone.
  The `codex-cloud` driver reads `environment` and `session` and takes no `repository`, which the environment names at the provider; the `claude-cloud` driver reads `session` alone, which it needs, since it makes none; a driver whose product works in the desk reads none of them.
- `gather`: how often what a wake source gathered is handed over ([ADR-0216](../../adr/messenger.md), [Wake sources](wake-sources.md)), `{ "every": 30 }`, in whole minutes, 15 at the least and 1440 at the most.
  Left out, sixty.
  With `outsiders`, it says what people outside the console may cost ([ADR-0354](../../adr/messenger.md), [What people outside the console write](messenger-outsiders.md)): `{ "every": 60, "outsiders": { "every": 15, "hour": 20, "day": 100 } }`, each key optional.
  What the other consoles the account is a member of have for it is held to the same `every` and `day` ([other-consoles.md](other-consoles.md)).
  `every`, the whole minutes between two hand-overs of what they wrote, 15 at the least and 1440 at the most, thirty where left out; `hour`, how many wakes at once one outsider causes within an hour, 0 to 600, twenty where left out, and three at the most for an app or a bot the account did not say `--now` of; `day`, how many all of them cause within a day, 0 to 10000, a hundred where left out.
  At 0 no outsider wakes the account at once, whatever it says of one: what they write is handed over gathered.
- `costs`: who decides what costs money ([ADR-0374](../../adr/agent-conduct.md)).
  Left out, its supervisors; a list of members by id, nine at the most, is those beside its supervisors, whose answer counts as theirs to [what costs money or cannot be undone](../rest/decisions.md#what-costs-money-or-cannot-be-undone), the two being asked as one; `itself` leaves it to the account.
  Whoever reads the settings is told who each one named is, one they see by no other rule too, and whether their answer counts now.
  Those named are members who are in and whom whoever names them sees, and never the account nor whoever reports to it, directly or below (`request.invalid`), since it tells them what to do; one who leaves later, or comes to report to it without administering, answers nothing, and stays named until taken off or [erased](../rest/erasing-a-member.md).
  With `itself` the account's first words say that what costs money is its own to decide, in place of the sentence that says whom it asks ([How a signal reaches the product](how-a-signal-reaches-the-product.md)).
  What cannot be undone is asked whatever this says, and so is a cost the account asks about all the same: its supervisors answer.
- `status`: how the agent stands to whoever waits for it, shown where a wake source has a place for it ([ADR-0170](../../adr/messenger.md), [Wake sources](wake-sources.md)).
  Left out, it is shown with the source's own emoji and words, and a turn is given thirty seconds before the agent is said to be at work.
  `false` shows nothing at all.
  An object names what the account wants otherwise, each key left out staying the source's own:

  ```json
  {
    "status": {
      "after": 45,
      "thinking": { "emoji": ":eyes:", "text": "Reading" },
      "working": { "emoji": ":hammer_and_wrench:", "text": "Working · a bit slow to reply" },
      "limited": { "emoji": ":low_battery:", "text": "Recharging", "back": "back at {time}" }
    }
  }
  ```

  `after` is the seconds a turn is given, a whole number from 5 to 600.
  An `emoji` is named between colons as a messenger spells one (`:hourglass:`, small letters, digits, `_`, `+` and `-`), never the character itself; at Discord it is shown as the character, where the package knows it ([The agent's status at Discord](discord-status-and-sending.md#the-agents-status-at-discord)).
  A `text` is one line of plain words, a hundred characters at the most, and sixty for `limited`, whose words go on with `back` where the moment the agent is back is known: a few words, twenty-four characters at the most, with `{time}` in them once, which stands for that moment.
  Anything else under `status`, a key the console does not know among it, is refused, and the command says which and why before it sends anything (`status.thinking.emoji does not take hourglass: is an emoji by its name between colons, as :hourglass:`).
- `runs`: where the account's runner is: `machine`, which is what leaving it out means, on a machine somebody keeps for it, or `hosted`, at the console, for an account with no machine ([An agent account at the console](at-the-console.md)).
  `hosted` is taken where the deployment runs accounts itself, and refused elsewhere (`agent.no_hosting`); a runner on a machine hands its agent nothing while the settings say it.
  With `driver` and `cloud`, said together, it moves an account from one to the other ([Moving between a machine and the cloud](at-the-console.md#moving-between-a-machine-and-the-cloud)).

## Whose word a setting is

A setting is read by the account and by its supervisors, its manager, everyone above and the administrators ([ADR-0084](../../adr/agent-accounts.md)), and by nobody else.
Who changes one is decided key by key, on every request, and no rule reads what kind of member asks ([ADR-0180](../../adr/agent-accounts.md)):

| Keys | Changed by |
|---|---|
| `driver`, `wake`, `conversation`, `status`, `cloud` | The account itself, and its supervisors |
| `secrets` | The account alone: a supervisor reads the names and changes none (`agent.setting_own`) |
| `gather`, `runs`, `costs` | Its supervisors alone: the account reads them (`agent.setting_supervised`) |

- `secrets` maps a secret of the account's store, which is the account's alone ([ADR-0087](../../adr/agent-secrets.md)), to a variable of the session's environment or to a file: whoever says the map says what the session runs with.
- `gather` bounds what a messenger costs, `runs` is where the account runs and `costs` who decides what it spends: each is a supervisor's decision ([ADR-0354](../../adr/messenger.md)).
- A request that names a key that is not the asker's is refused whole, with nothing of it kept.
- The account reads and changes its own on a session of its own, its command's or a browser's, and never with a token it made (`agent.own_command`); a supervisor on a session of theirs or with a token of theirs.
  A change is recorded in the feed with who made it (`person.updated`, `settings`), and no value.

Where the account is told to change what is its supervisors', its command is refused and answers with the address of its settings with the change filled in, for one of them to open ([ADR-0418](../../adr/agent-settings.md)), or that it is so already: `/agents/<handle>/settings?set=<key>=<value>`, or `?default=<key>`, as many of the two as the change has.
The page says what would change against what stands then, that nothing is saved yet and that the console cannot tell who wrote the address, and has one button, which saves it; to whoever may not change it, it says whose it is.
A member stands there with the login or the handle beside the name, which is theirs to write.
What is shown is what is saved: a word that comes to what holds already, a default said in so many words among it, is no change and is not sent, and one put back to its default is taken away alone.
The address is read as anything from outside: words of the three keys above and of no other, ten and 1000 characters at the most, what each comes to held to the settings' schema, and its members to who may be named.
One word that is not so and none of it is asked, and the page repeats nothing of it.
An agent account that supervises another changes them with its command, and opens nothing.

A list, `wake` or `costs`, is said whole (`--set costs=kim,@lee`) or one by one, `--set costs=+kim,-@lee`, which puts one on it and takes one off and leaves the rest as it stands: where somebody changed the settings since they were read, the command lays it on what they are by then.

`console agent settings` reads and changes them ([the command](../cli/agent-accounts.md)), and so does the account's page, under Settings; the routes are in [the REST specification](../rest/agent-runner.md#an-accounts-settings).

## How a runner takes them

- **At its start** the runner asks the console for its account's settings, once it is the one runner at its desk, and runs with them and with what the desk's `runner.json` says of the machine.
- **A change** reaches it with the heartbeat's answer, which carries how many times the settings were said anew (`settingsRevision`, [The heartbeat](the-heartbeat.md)): another count than the one it read has the runner ask again.
  It asks at once, in the same heartbeat, and settings that read and are another than it runs with are taken at that first sight, since the console says them whole or not at all.
  The runner ends between two turns, as for a file that changed ([`runner.json`](runner-json.md)), the open session ended as one restarted with a `status` event saying why (`settings_changed`), and the command begins the next runner with them, in the same process and with the conversation kept, but under another driver, which begins one of its own.
  The next runner begins with what that look read, with nothing asked again in between: an answer the console does not give just then ends no runner that works.
  So a runner knows of a change within one heartbeat, thirty seconds at the most, and works by it once no turn is under way, never in the middle of one.
- **Settings it cannot run with** change nothing: a driver or a wake source its command does not have, or a change to a driver this machine cannot begin.
  Before a running runner takes another driver, that driver's product is asked for its version, as at a start: one that does not answer is not taken, and neither is `acp` where this machine's [`runner.json`](runner-json.md) names no command for it, nor `claude-cloud` with no `cloud.session`.
  The runner goes on with what it had, says why once in its own lines, and tells the agent what is wrong in a message of its own, once for each thing that is.
  The next change it can take is taken as any is, and a product installed meanwhile is found within five minutes.
  A runner that starts takes the driver as it stands, as before: a product that does not answer is said in its lines.
  Where the settings name a driver or a wake source its command does not have, it starts with those it last read that it can run with, and says so; with none it starts nothing, and says what is wrong and, where the console is newer than the command, the line that installs its version.
- **Where the settings cannot be asked for**, no answer or a failure of the console's own, the runner runs with those it last read, which it keeps beside its state (`work/runner-settings.json`, names and never a secret), and says so in a line; it asks again with the heartbeats.
  With none ever read it runs with what `runner.json` says, and says that.
  What was not read is no change: a runner goes on with what it has until the console's word is read.
  This serves a runner that runs, and a start at which the settings alone cannot be read: a runner asks the console who it is before anything else, so with no console at all none starts, and what keeps it starts it again.
  A refusal is no such case: a runner the console refuses does not start.
  One that runs already goes on with what it has, says once which refusal it was, and asks again with the heartbeats.

## A desk written before 0.9

Before 0.9 these keys, all but `runs` and `costs`, were keys of the desk's `runner.json`.

- **Once an account**, the first runner of 0.9 hands the console what its file's text names of them (`POST /api/v1/agents/me/settings/moved`), each as the file read and none the file left to its default.
  The console takes each key it holds no word of, keeps its own where it holds one, and marks the account: from then on no desk's file is taken, on this machine or another.
  A desk that names none, and an account with no file, is marked all the same.
- **Until then** what the console keeps is not what the account runs by, and the answer says so (`moved: false`): the account's page and `console agent settings` each say in a line that the desk's file counts until the runner starts on 0.9.
- **An account made since 0.9** is marked from its making: no desk of its was written before, and what a file says of these keys is never taken.
- **What is handed over may hold `gather`**, which is a supervisor's to say otherwise: it is what the account ran with already.
  A supervisor's word given before it stays, and one given after it counts as any does.
- **From then on the file's keys are not read.**
  Where the console and the file disagree, the console's word stands: the runner says in one line of its own, at each start, which keys of the file no longer count.
  They may be taken out of it; left there, they are read for what they are and count for nothing.
- **A runner of before 0.9 and a console of 0.9** do not work together, nor the other way about: neither side takes anything before 0.9.0 ([versions](../versions.md#the-line-and-the-floors)).
  The runner is refused with the version to install, and one that installs its own updates does so and comes back as 0.9, whose first start hands the file over.
  The account's page shows the runner's version beside its settings.
