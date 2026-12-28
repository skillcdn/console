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
  Whatever they name, the runner reads every value of the store, when a session starts and when the store says one changed, to take them out of what it reports.
  Fifty variables and fifty files at the most.
- `cloud`: where a product works that works on a machine the runner cannot reach ([A desk away](a-desk-away.md)), for a driver of such a product, as `{ "environment": "...", "session": "...", "repository": "owner/name" }`, each key left out where nothing is to be said.
  `environment` is the id the provider gives the environment the account's work begins in, `session` a conversation there to go on with in place of the one the runner keeps, and `repository` the repository the desk is checked out from there, for a driver that is told one.
  The first two are one word each, of letters, digits, dots, hyphens and underscores, 100 characters at the most, and each is handed to the product's command as one word; a key the console does not know is refused.
  None of them is a secret, and none is a credential of the provider's.
  `session` may also be the address of a session at the product's page, `https://claude.ai/code/<id>`, as a person copies it there, of which a driver hands its command the id alone.
  The `codex-cloud` driver reads `environment` and `session` and takes no `repository`, which the environment names at the provider; the `claude-cloud` driver reads `session` alone, which it needs, since it makes none; a driver whose product works in the desk reads none of them.
- `gather`: how often what a wake source gathered is handed over ([ADR-0216](../../adr/messenger.md), [Wake sources](wake-sources.md)), `{ "every": 30 }`, in whole minutes, 15 at the least and 1440 at the most.
  Left out, sixty.
  With `outsiders`, it says what people outside the console may cost ([ADR-0354](../../adr/messenger.md), [What people outside the console write](messenger-outsiders.md)): `{ "every": 60, "outsiders": { "every": 15, "hour": 20, "day": 100 } }`, each key optional.
  `every`, the whole minutes between two hand-overs of what they wrote, 15 at the least and 1440 at the most, thirty where left out; `hour`, how many wakes at once one outsider causes within an hour, 0 to 600, twenty where left out; `day`, how many all of them cause within a day, 0 to 10000, a hundred where left out.
  At 0 no outsider wakes the account at once, whatever it says of one: what they write is handed over gathered.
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
- `runs`: where the account's runner is: `machine`, which is what leaving it out means, on a machine somebody keeps for it, or `hosted`, kept by the deployment itself for an account with no machine.
  `hosted` is kept and shown, and nothing serves it yet: no release starts a runner for such an account, its page says that it waits, and a runner started on a machine for it says one line and goes on.

## Whose word a setting is

A setting is read by the account and by its supervisors, its manager, everyone above and the administrators ([ADR-0084](../../adr/agent-accounts.md)), and by nobody else.
Who changes one is decided key by key, on every request, and no rule reads what kind of member asks ([ADR-0180](../../adr/agent-accounts.md)):

| Keys | Changed by |
|---|---|
| `driver`, `wake`, `conversation`, `status`, `cloud` | The account itself, and its supervisors |
| `secrets` | The account alone: a supervisor reads the names and changes none (`agent.setting_own`) |
| `gather`, `runs` | Its supervisors alone: the account reads them (`agent.setting_supervised`) |

- `secrets` maps a secret of the account's store, which is the account's alone ([ADR-0087](../../adr/agent-secrets.md)), to a variable of the session's environment or to a file: whoever says the map says what the session runs with.
- `gather` bounds what a messenger costs, and `runs` is where the account runs: both are decisions of a person ([ADR-0354](../../adr/messenger.md)).
- A request that names a key that is not the asker's is refused whole, with nothing of it kept.
- The account reads and changes its own on a session of its own, its command's or a browser's, and never with a token it made (`agent.own_command`); a supervisor on a session of theirs or with a token of theirs.
  A change is recorded in the feed with who made it (`person.updated`, `settings`), and no value.

`console agent settings` reads and changes them ([the command](../cli/agent-accounts.md)), and so does the account's page, under Settings; the routes are in [the REST specification](../rest/agent-runner.md#an-accounts-settings).

## How a runner takes them

- **At its start** the runner asks the console for its account's settings, once it is the one runner at its desk, and runs with them and with what the desk's `runner.json` says of the machine.
- **A change** reaches it with the heartbeat's answer, which carries how many times the settings were said anew (`settingsRevision`, [The heartbeat](the-heartbeat.md)): another count than the one it read has the runner ask again.
  Settings that read and are another than it runs with are taken as a file that changed is ([`runner.json`](runner-json.md)): seen so twice a heartbeat apart, the runner ends between two turns, the open session ended as one restarted with a `status` event saying why (`settings_changed`), and the command begins the next runner with them, in the same process and with the conversation kept.
  So a change is at work within about a minute of a turn's end, and never in the middle of one.
- **Settings it cannot run with**, a driver or a wake source its command does not have, change nothing: the runner goes on with what it had, says so once in its own lines, and tells the agent what is wrong in a message of its own, once for each thing that is.
  A runner that cannot start with them at all says which and ends: `console agent settings` puts them right from the same machine.
- **Where the console cannot be asked**, no answer or a failure of its own, the runner runs with the settings it last read, which it keeps beside its state (`work/runner-settings.json`, names and never a secret), and says so in a line; it asks again with the heartbeats.
  With none ever read it runs with what `runner.json` says, and says that.
  A refusal is no such case: a runner the console refuses does not start.

## A desk written before 0.9

Before 0.9 these keys, all but `runs`, were keys of the desk's `runner.json`.

- **Once an account**, the first runner of 0.9 hands the console what its file's text names of them (`POST /api/v1/agents/me/settings/moved`), each as the file read and none the file left to its default.
  The console takes each key it holds no word of, keeps its own where it holds one, and marks the account: from then on no desk's file is taken, on this machine or another.
  A desk that names none, and an account with no file, is marked all the same.
- **From then on the file's keys are not read.**
  Where the console and the file disagree, the console's word stands: the runner says in one line of its own, at each start, which keys of the file no longer count, and that 0.10 reads none of them from a file.
  They may stay in the file through 0.9: a command of before 0.9 runs by them, should the machine's command go back.
- **At a console of before 0.9**, which keeps no settings (the route answers `not_found`), a runner of 0.9 runs by the file's keys as before, and a setup writes them into a new desk's file; nothing is said, since the file is where such a console's account says them.
  When that console moves to 0.9, the runner's next start hands the file over.
- **A runner of before 0.9 at a console of 0.9** goes on reading its file and knows nothing of the settings: a change made at the console is not at work until the account's command is updated, at whose first start the file is handed over once and the console's word stands.
  The account's page shows the runner's version beside its settings.
