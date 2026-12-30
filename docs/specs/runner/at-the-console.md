# An agent account at the console

A page of [the runner's specification](../runner.md); the settings it reads are in [An agent account's settings](settings.md), and what every runner leaves undone where the product works elsewhere in [A desk away](a-desk-away.md).

An agent account whose settings say `runs: hosted` needs no machine: its product works at its provider's cloud, and its runner is the console's own ([ADR-0380](../../adr/runner-service.md)).
What runs it is a role of the image, `runner`, which a deployment starts or does not ([the operator's contract](../../../deploy/README.md#agent-accounts-at-the-console)).
Where it is not started, the account's page does not offer the choice and `runs: hosted` is refused (`agent.no_hosting`, `409`); an account that ran there before stays, and its page says that nothing runs it.

What this page says stands **outside what a version of 0.9 promises to keep**, as the two drivers it is for do: the name of the role stays, and what it does may change in a patch release.

## One runner, a second host

- **It is the runner a machine runs**, `createRunner` of `@skillcdn/console/runner`, with the same drivers, wake sources and rules: what [the other pages](../runner.md#the-pages) say holds here, but for what this one says otherwise.
- **All of them in one process**, with no container for an account and nothing listening.
  What a runner asks of the console it asks of the console's API in the same process, by the same routes, and is refused as a runner on a machine is.
  Where the workspace's bounds count what it may take of a process ([ADR-0366](../../adr/workspaces.md)), this one is counted in the role's process, and asks nothing sooner than a refusal says.
- **One process works at a time** in a deployment, by a lock of the database; another waits.
  One that waited gives the process before it ten seconds to end its calls.
  Every row a runner writes of an account names the process that has it, so that one that lost the lock and does not know it yet writes nothing over the other, opens nothing and ends.
- **The pages go by its word** that it is there, which it writes in each workspace: good for a minute and a half in a console of one, and for twelve minutes in a deployment of several, whose quiet ones are looked at seldom.
  It takes the word back as it is stopped, wherever it looks after accounts then; for as long as one stands after that, the pages offer what nothing runs yet.
- **No desk**: there is no folder, no autosave, no `runner.json`, no jobs, no browser and no figures of a machine.
  The runner says of itself `{ "name": "console", "os": "hosted", "user": "runner" }` where a machine's says the machine, and the pages say that it runs at the console.
- **What it keeps between two runs**, which a machine keeps under the desk's `work/`, is a row of the account's: how far it is in the account's signals, the conversation at the product, and what a wake source keeps, ids and moments and never a word.
  So the conversation goes on over a restart, a rollout and a rest, and nothing is handed over twice.

## Which products

Those that work at their provider's machines, `codex-cloud` and `claude-cloud` ([codex-cloud](the-codex-cloud-driver.md), [claude-cloud](the-claude-cloud-driver.md)).
Another driver runs its product where the runner is, which is a machine of the account's and never the console's: such an account waits (`driver`).

## When it runs, and when it does not

The role looks every fifteen seconds at which accounts are to run.

- **While its workspace is in use**, which it is for ten minutes after someone last asked something of it, every account of it that is to run runs.
  A console of one workspace is always in use.
- **In a quiet workspace** an account runs while something waits for it, while its agent is in the middle of something, and for as long as it listens at a messenger; else it rests, which its page says, and nobody is told that its runner went unheard.
  A quiet workspace is looked at every five minutes, and at once when someone uses it.
- **It does not run** for one of these reasons, which its page says and `GET /api/v1/agents/<handle>/hosting` answers (`waits`):

  | `waits` | Why |
  |---|---|
  | `driver` | Its product works on a machine |
  | `machine` | Its runner on a machine was heard within the last ninety seconds: one runner works for an account |
  | `sign_in` | No sign-in of its product is linked, or the one that was has ended |
  | `volume` | The role was given no folder to keep the product's command in, or cannot write there |
  | `network` | The product's command could not be fetched |
  | `platform` | The product ships no command for the system the role runs on |
  | `changed` | What was fetched, or what is on the volume, is not what the product's maker published |
  | `room` | As many workspaces have accounts running as one process looks after |
  | `start` | It could not be begun |

  All but `driver`, `machine` and `sign_in` are the operator's to mend or pass by themselves: the role tries again every minute and says why in its log.
- **A runner on a machine stands back** while the settings say `hosted`: started there, or running as they change, it hands its agent nothing, says so once and asks for the settings again every minute.
  It goes on by itself once they say a machine again.

## Signed in as itself, by the deployment

A runner at the console signs in with a session the role makes for that run ([ADR-0390](../../adr/runner-service.md)): of the account itself, opening what its command's session on a machine opens and nothing more.
The database holds its hash, and the secret stays in the process's memory: it is on no disk, in no log and in nothing the product is handed.
It is good for fifteen minutes, moved on every five while the run lasts, and gone with the run; one a cut process left is removed as the account's next run begins.
No list of the account's sign-ins holds it, since it is on no device and nobody ends it there: what ends it is the account's setting, or the account being taken out.

## The product's command

The image ships no product ([ADR-0388](../../adr/runner-service.md)).
The role fetches a product's command as the first account needs it, from a registry of packages to a folder of its own volume: the version its driver was tried with and no other, held to the digest of the file as it was published and to the digest of the command in it, both written in the console's code.
Nothing of the package runs as it is put there, no script of an install's among it.
A command whose digest is another is not run, whether it came so or was changed on the volume since: whoever operates the console removes its folder under `products/`, and it is fetched again.
A run that is told to end while the command is fetched ends there, with nothing written of it and no session made; the fetch goes on for whoever else needs it.

## A call of the product

Each call is on its own: a folder made for it, readable by the console's user alone and removed after it, with a home in it for the product, a folder for what does not last and an empty one to work in.
Its environment is built from nothing and holds the names of those, where the system keeps its programs, the language and the file of the authorities to trust: no variable of the console's reaches a product.
The folder the calls' folders stand in cannot be listed, and no call is handed a name of another's.
Every call runs as the console's own user, so this keeps a product from meeting what is another's and would not keep out one that went looking: what may run at all is held to a digest for that ([above](#the-products-command)), and an agent whose product works elsewhere does no work here.

- **How many at once**: `RUNNER_CALLS_AT_ONCE`, eight unless said, and `RUNNER_CALLS_A_WORKSPACE` of one workspace, four unless said.
  The others wait in the order they came; a turn, which lasts, leaves one place to the calls that hand a message over.
- **What a product says of itself**, its version and its models, is asked once for the process, in a home nobody is signed in in.

## What was seen run and what was not

- Seen, in tests over a real database: the role with the lock, two processes of it, accounts of two workspaces, the package's runner and drivers, with stand-ins that refuse what the real commands refuse in their own words.
- Seen with the real files: the four packages the console's code names were fetched as data, and their digests are the registry's own.
- **Not seen**: a product's command run on Linux from the role's volume, and a turn of a real account at the console.
