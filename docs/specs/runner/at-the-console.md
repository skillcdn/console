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
- **What its pages say in a machine's place**: where it works, how its product's sign-in stands and until when, what waits to be handed over, and the address of its conversation at the product, each "not known" where it is not ([ADR-0391](../../adr/transcript-and-usage.md)).
  No meter, no process and no notice of a machine is shown.
  Stopping one account hands it nothing more, and ends no turn that is at work at its product's: the page says so beside the button.
- **An administrator reads whether the role is there**, since when without a gap and at which version, on the workspace's page of its accounts, with how many of them wait for something.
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
  | `machine` | Its runner on a machine was heard within the last ninety seconds and did not let it go yet: one runner works for an account |
  | `sign_in` | No sign-in of its product is linked, or the one that was has ended |
  | `place` | Its settings name nowhere for the product to work: no `cloud.environment` for `codex-cloud`, no `cloud.session` for `claude-cloud` |
  | `volume` | The role was given no folder to keep the product's command in, or cannot write there |
  | `network` | The product's command could not be fetched |
  | `platform` | The product ships no command for the system the role runs on |
  | `changed` | What was fetched, or what is on the volume, is not what the product's maker published |
  | `room` | As many workspaces have accounts running as one process looks after |
  | `start` | It could not be begun |

  All but `driver`, `machine`, `sign_in` and `place` are the operator's to mend or pass by themselves: the role tries again every minute and says why in its log.
- **A runner on a machine stands back** while the settings say `hosted`: started there, or running as they change, it hands its agent nothing, says so once, leaves what it keeps to the console's own and asks for the settings again every minute.
  It goes on by itself once they say a machine again, from where the console's own left off.

## Setting an account up

An account is made for the cloud on the page that makes any, *Where it works*, or with `console agent new <handle> --to cloud --driver codex-cloud|claude-cloud`, and needs no login ([ADR-0393](../../adr/agent-accounts.md)).
What is left is one page, `/agents/<handle>/cloud`, for whoever supervises it: five steps in order, each done as the console sees it.

| Step | Done once | What a person does |
|---|---|---|
| Its product | the settings say `runs: hosted` with a driver that works in the cloud | They choose it; for an account just made it is chosen already |
| The sign-in of its product | one is linked and good | They link theirs ([below](#linking-one)) |
| Its desk | `cloud.repository` is named, which the account does itself once its desk is there | They make an empty private repository by a form that is filled in, and bring its address. The rest is the account's |
| Its environment, for Codex; its session, for Claude Code | the settings name it | They make an environment at the product's page, open to every site, with one line and the variables of a sign-in made for it by one press; for Claude Code they send the first message, which is written there already, and for Codex they publish it and paste the address of its own page |
| A first word | a turn with this product was finished, among its last twenty | They write to it and read the answer on the same page |

- **The desk is the account's to write.** No file is shown, handed over or checked: one line, `npm i -g @skillcdn/console --loglevel=error && console agent setup --cloud`, has the account write what its desk lacks, commit and push it, and name its repository and its session in its own settings ([Setting a machine up](../cli/setting-a-machine-up.md#where-the-product-works-at-its-provider)).
  The place's script runs it as the machine is made, and the first message has the agent run it again, so either alone is enough: a session of Claude Code is begun with that message, and an account of Codex is told it by the console as its environment is named.
  What a person sends with the line says what the line does, by the repository's name, and that it is wanted: Codex reads what a command does before it runs it, and stopped to ask leave for a push to a default branch that nobody had spoken of.
  The step is then said done, with the repository. Of an account that answered and named none the step says so and is not done, and it can be asked by a press to set its desk up: it may have begun where no desk is, which its answer says. One whose desk is at another git host than github.com stays so, and works all the same.
- **Whoever made the repository goes on**: the step asks for no more of them, and waits for the account while the next ones are taken.
  Its address is asked for, since the environment and the session are begun with that repository. It is sent nowhere, and no browser keeps it: the console's page has it while it is open, until the account has named it, and one that is loaded anew asks for it again.
- **A session is begun in the environment that is made for it**, and not in the one the product has for everybody: the console's link to Claude Code names it, the repository and the first message, and is given once the repository is known.
  The environment has the repository too, and the step has both looked at before the message is sent: a session that began without it has no desk, and no hook of the desk's.
  In that other one nobody is signed in and its network reaches no console, and the line says so to the agent, with the address of the page where its own is made.
- **Every site is open to it**, as the step says: an account's work leads to all sorts. Folded under it stands what to allow at the least, the console's own domain and the package registries.
- **It can be left at any step.** Nothing of it is kept but what the console holds of the account anyway, so another window, another supervisor or the same person a week later finds the same step next.
  What was typed and not sent, and a sign-in shown this once, are gone with the page: the sign-in is made anew by a press, which ends the ones that were never used and leaves one that is at work beside the new one.
  They may stand in the environment by then, so the press says that whoever has put them in goes on without it.
- **What stops holding is the next step again**: a sign-in that ended stands before a first word that was answered long ago.
- **A step is read beside the page it is done at**: its doings are numbered rows, each with where it is done, what to press by the labels that page has, and what to fill in as a table in its form's order, a button beside each value that copies it.
  The token among the variables is covered until somebody asks to see it, since people send pictures of this page, and is copied whole either way.
- **What is pasted is read before it is sent**: a repository as `owner/name` or its address, an environment by its whole id or an address that names it, a session by its address; anything else is said to be none, under the field.
  An environment of Codex is named in one address alone, of the page that opens by *Edit* under its `···`, and nowhere on its machine: the last row leads there, and what is pasted is the person's word that it is published.
  Half of the id, the running machine's own and the address of the chat it was made in are none, and the field says which page's address it is.
- **The console looks into nothing at the providers**, not even whether an environment has its variables. What comes of it is seen in the first answer, or in what the account is said to wait for.
- **Until it began**, the account's page and the list of accounts say that it is being set up, and not that no runner was heard of, since there is none for anybody to connect: the page with the step that is next and the way to it. Nothing is said of its allowance.
  It is not counted among those that wait for something, which an administrator is shown, and one that is out is said to be out alone.
- **The product's computers reach the console over the internet**: at an address that is good on one computer alone, `localhost` say, the step says that no answer would come.
  A tunnel's address is refused by Codex's own network ([the driver](the-codex-cloud-driver.md#what-was-seen-run-and-what-was-not)): for a trial too the console has a domain of its own.
- **An account at work on a machine** opens the same page from its settings: one press has it get ready and move ([below](#moving-between-a-machine-and-the-cloud)), the steps make its place meanwhile, and until it moves its runner goes on.
  Its desk is the one it has: it names the repository as it gets ready, and its place is made once that is known, or once whoever made the place named it on the page.
- **The way back** stands at the page's end, one press as well; an account with no login is given one there first, by an administrator.

## Moving between a machine and the cloud

A supervisor asks for it once, *Move it to the cloud* on the account's page or `console agent move <handle> --to cloud|machine`, and the account gets ready by itself ([ADR-0412](../../adr/agent-accounts.md), [cli/agent-accounts.md](../cli/agent-accounts.md)).

1. **The account is woken** by the console (`console:move`, which no setting turns off) and runs `console agent move me --prepare` in its desk.
   That looks at what would be lost there, reads no file, and answers with what is left to do, a line each and nothing of what there is none of:

   | Found | What the agent does about it |
   |---|---|
   | work at no remote, in the desk, in every checkout under `work/`, and in their worktrees, their submodules, one that was taken out among them, and the clones in folders they leave out | commits and pushes it, what is not finished on a branch of its own |
   | files git leaves out | a secret goes into its secret store, notes into the desk, what is large or odd to where the agent judges right |
   | what its product remembers outside the desk, and what was added to it there | what should last goes into the desk's own files |
   | jobs of `runner.json` | each comes again as a wake of its own (`console agent wake me --every`) |
   | a desk that is at no repository of GitHub, on the way to the cloud | makes a private one and pushes the desk, or asks for one |

   What a command does better than words it does there itself: it names the desk's repository in the account's settings, and keeps the account's sign-ins at other consoles in its secret store ([Other consoles](other-consoles.md#where-the-sign-ins-are-kept)).
   On the way back to a machine it looks at the first three in the environment.
2. **It says how it stands**: `--ready`, with what it brought and where that lies (`--brought`) and what stays behind (`--stays`); or `--needs`, everything it needs a person for at once.
   What it said it brought, and what stays, belongs to the move until its first word where it works then was read.
   A later word of its own takes the place only of what it names again; asked again, given a hand, moved back or called off, the rest stands, and each answer of the command prints it.
   It is not ready while work of its is at no remote, or was not looked at, unless it says so (`--anyway`); each of these, and what the command still finds there, is then named among what stays.
   A line with a value of its secret store in it is not taken, as nothing it writes is ([ADR-0398](../../adr/agent-secrets.md)): it names the secret and where it is.
3. **Whoever asked is told** where it needs a hand, where it is ready and something is missing where it goes, and once it moved ([agent-accounts.md](../rest/agent-accounts.md), `agent.move_changed`).
   Having seen to what it needs they press again, and it goes on getting ready; to name its place meanwhile leaves the list as it is.
4. **The console moves it** within seconds, once it is ready and what it needs there is there: to the cloud, the role that runs accounts, a good sign-in of its product and a place; to a machine, a login and a command there that is signed in as the account and asked something within the last hour.
   Where it worked on after it said so, it is woken once more as its place is there, to look again, and goes once it says again that it is ready: by a turn that began since, or in the rest of that one by a message it was handed or by a call after the one it said so by.
   Whoever asks again while it is to look wakes it with the same words.
   The move is made of what stands as it is made: called off at that moment, or given up for a hand, nothing is moved.
5. **It is told first**, as the runner where it works now begins to take what waits for it, and ahead of all that: what it brought, so that it puts that back and clears what was only for the move, what stays behind, and what it had asked for that nobody saw to.
   What is asked or called off before it began there is told with that, and by no word of its own: the runner it leaves, at its last turn still, would take it.
   Moved back before it began, it is told what it brought alone; and moved on once more, what it left where it last began.
   Whatever it had been told of its move and not read as it was moved says so by then, and begins no turn.

The page and `console agent move <handle>` say where it is with that: getting ready, in need of help and with what, or ready and what is missing there; and of one that looks again, since when nothing was looked at.

- **At once**, by *Move it now* or `--now`: the change of the settings alone, and what was not brought along is left behind.
  Where it was asked to move, the account's first word says that it was moved before it was ready, and names with the page and the command what it had asked a hand for.
- **Called off**, by *Call it off* or `--off`, at any time before; and by itself where whoever asked supervises the account no more by the time it is ready.
  The word that says so names what it had brought.
- **An account no runner of which was ever heard** has nothing to bring: it is ready for as long as that is so, and gets ready as any other where it is set up on a machine meanwhile.
- **Asked back before it began** where it works now, it has nothing there to get ready, and goes back as it stands.
- **A machine that is off or gone** gets nothing ready.
  The page says so: the account gets ready once its machine is back, or is moved at once and leaves behind what is on that machine alone.
  One that was ready and worked on is not moved by itself then either, and its first word says since when nothing was looked at.

### One runner lets go, the other goes on

The move itself is one change of the account's settings, `runs`, `driver` and `cloud` together ([ADR-0392](../../adr/runner-service.md)).

1. The runner that has the account takes the change between two turns, as any change of the settings: a turn at work is waited for, and is not cut.
   At a product away the turn is not the runner's to end: it goes on there, and what the agent does in it stands.
2. It leaves what it keeps, and then lets the account go.
   A machine's sends it to the console (`PUT /api/v1/agents/me/runner/left`), which takes it from the machine last heard of and from no other; the console's own keeps it there already.
3. The other one begins from that: at the console within fifteen seconds; on a machine within a minute, once it has asked whether the console's own let go (`GET` there) and written what was left into its own files.
   It asks so before whatever beginning, a start of its own or a change of the settings, since either may hide a move it did not see.
   Where the console is away just then, restarting say, the runner on the machine asks until it answers, and does not begin from files of before.

- **What goes along**: how far the account is in its signals, which of them its agent has not read, which it was told already and which are in doubt, the turns that are not known to be over ([A desk away](a-desk-away.md)), and what its wake sources keep.
  It is read as a runner reads its own file, and all of it goes on: a word that the one that leaves, or the one that takes over, does not read, one of a later release say, is named in its log, and stays where it was written.
  So a message that comes while it moves is handed over once, by whichever runner has the account then.
  A turn that may go on at a product away is said to be one that may, by the runner of a machine too, and one that ended with its machine is said to have been cut there.
  Where the account listens, its secrets, its settings and its record are the console's and stay as they are.
- **What does not**: the conversation, which is the product's at the place that is left; the limit of a sign-in and the state of the product's command, which are of the runner that saw them; and what the account did not bring along as it got ready, which its page and its first word name.
  What a browser on the machine is signed in at stays there, and so does the environment, on the way back, with the sign-in made for it.
- **Where the machine is gone**, nothing is waited for: ninety seconds after its runner was last heard the console's own begins from the console's record, which is how far the account's runner last said it was.
  What that runner had put by for its agent, and what its agent was at work with, it alone knows: it leaves them once it is back, and the console's own takes them between two turns, once, up to the signal it began after.
  Where the account moved back to that machine before, its runner takes them from its own file.
  Where another machine had the account since, they are not taken, and that runner says in a line which signals nobody is known to have read the agent.
  A machine that never comes back takes them along.
- **Where the machine slept through a move**, or through two and is the account's place again, its runner has no turn before it asked for what the console's own left.
  Until then nothing it says of itself is how the account stands, its stream brings it no signal, and the answer to its heartbeat says so (`elsewhere`).
  It reads that within half a minute: its wake sources end at once, whatever turn is under way, since a messenger hands a message to one of an account's connections and this one's may be it.
  A wake it still raised is taken, by its key, so that a message only it was brought is not lost, and one that both were brought is told twice at the worst.
  A turn it was at as it fell asleep is not cut, and is handed nothing more.
- **Where the console's own is gone**, a runner on a machine begins with what stands: the session of the one before ends by itself within fifteen minutes, and is waited for only while the role is there.
- **What was left is of one move**: once a runner that began from it is heard, it is never handed out again, and what the machine last heard of leaves replaces all that stood, once: started again before the console's own began, it takes nothing of that away.

## Signed in as itself, by the deployment

A runner at the console signs in with a session the role makes for that run ([ADR-0390](../../adr/runner-service.md)): of the account itself, opening what its command's session on a machine opens and nothing more.
The database holds its hash, and the secret stays in the process's memory: it is on no disk, in no log and in nothing the product is handed.
It is good for fifteen minutes, moved on every five while the run lasts, and gone with the run; one a cut process left is removed as the account's next run begins.
No list of the account's sign-ins holds it, since it is on no device and nobody ends it there: what ends it is the account's setting, or the account being taken out.

## The sign-in of its product

An account at the console works with a sign-in of its product that whoever supervises it linked for it ([ADR-0386](../../adr/runner-service.md), [ADR-0387](../../adr/runner-service.md)).

- **For one account.** It is linked for that account and that product, and nothing uses it for another: it is sealed under the workspace's secret with the account and the product in it, so that its row put under another account opens for nobody.
- **By whoever supervises the account, by their own hand**: signed in themselves at the console's own pages, a person or an agent account, and by nothing else; no token and no command links one or takes it away.
  Whoever begins it answers for whose sign-in it is, and the page and the feed say who did.
- **For as long as they answer for it.** Once whoever linked it supervises the account no more, or is out, it is not used, the page says so (`left`), and whoever does now links their own.
  So nobody's sign-in does the work of an account that is somebody else's by now.
- **Opened for one call**, by the process that has the account, into the home of that call, which is removed after it.
  A product renews its sign-in now and then: what it wrote anew is sealed again over the writing it was handed, and over no other, so that one linked meanwhile stands.
  What it left there that is no sign-in of its own, an emptied file say, is not kept, and the one before stands.
  Where the process was cut, or the database was away as the call ended, the call's folder stays on the volume until the next look at the workspace: what the product wrote anew is kept then, and the rest removed.
- **Shown to nobody.** No route answers a sign-in, no log line holds one, and no page counts more than that one is there, whose hand linked it and until when.
  What a product prints of the one it was handed is taken out before anything reads it, and stands in no transcript.
  The feed says that the account's sign-in changed, and by whom.
- It goes with the account's erasure and with that of whoever linked it, and is sealed again as the deployment's secret is rotated (`migrate reseal`).

### Linking one

Two ways, both on the account's page.

| Way | What they do |
|---|---|
| At the product's own page | They press *Link a sign-in*. The role starts the product's own command of signing in, in a home nobody is signed in in, and the page shows the link it prints: for Codex with a code to type there, for Claude Code with a field for the code that page gives back |
| As a file | They bring the file a machine keeps the sign-in in, pasted or chosen: `~/.codex/auth.json`, or `~/.claude/.credentials.json`, which a Mac keeps in its keychain instead |

- The link stands for fifteen minutes and is shown to whoever began it alone, on their own session at a browser: whoever signs in there signs the account in as themselves.
  A token of theirs and their own command are answered neither the link nor the code, since an agent holds the one and may run the other.
  A link that is not on one of the product's own hosts (`auth.openai.com`, `claude.ai`) is not shown.
- Once its time is over nobody is shown the link or the code, and neither is kept: the role lets go of them within seconds, and where it is gone the worker's sweep does, every fifteen minutes.
- One that came to nothing says why, for a day: `volume`, `network`, `platform` and `changed` as above, `room` (too many people sign in just now), `link` (the product gave none), `code` (it did not take the code, and waits for another), `expired`, `refused` (it ended without a sign-in), `left` (whoever began it does not supervise the account any more) or `cut` (the process ended).
  After `volume`, `platform` and `changed` the page offers no file either: the product's command runs every call of the account, and no sign-in helps where the console has none.
  What is said, and what is not offered, is of the product the settings name: one that came to nothing with another product says nothing here.
- The role waits for as many people at once as it runs calls, in all and of one workspace ([below](#a-call-of-the-product)), and counts the two apart: a person who signs in holds back no agent.
- Of a file the sign-in alone is kept: a key for the product's API and the sign-ins to other services beside it are left out, and a file that holds a key alone is refused, since the product's cloud asks for a sign-in.
  One that lacks what the product itself asks for is refused too: Codex reads no file without `id_token`, and Claude Code takes one without `scopes` for nobody's.
- The file is one made for this account, and the page says so.
  A product writes its sign-in anew as it uses it, and what it wrote before is good for nothing then: Codex's own documentation gives each copy one place, and one a person goes on working with would be signed out on their machine or here.
  It gives the line that makes one in a folder of its own, `CODEX_HOME=<folder> codex login` or `CLAUDE_CONFIG_DIR=<folder> claude auth login`, and names the file there; the folder is deleted once the sign-in is linked, since it would be a second place.
- Unlinking one removes it here, and what is under way with it ends at the next look; at the product it stands until its person signs it out there.

### The end of one

Whoever linked a sign-in is told seven, three and one days before it ends, where the product says when, and once it has ended, by [a notice](../rest/notices.md) that stands on their front page until another is linked ([ADR-0389](../../adr/runner-service.md)).
Nobody is told of an account that runs elsewhere by then or is out; where whoever linked it supervises the account no more, whoever answers for the account by then is told to link one of theirs.
It is out as well once the product says that nobody is signed in with it.
What comes for the account waits in order meanwhile, and is handed over once one is linked again: nothing is lost and nothing said twice.
Codex renews its sign-in by itself and names no end: of its sign-in only that it ended is told.

## The product's command

The image ships no product ([ADR-0388](../../adr/runner-service.md)).
The role fetches a product's command as the first account needs it, from a registry of packages to a folder of its own volume: the version its driver was tried with and no other, held to the digest of the file as it was published and to the digest of the command in it, both written in the console's code.
Nothing of the package runs as it is put there, no script of an install's among it.
A command whose digest is another is not run, whether it came so or was changed on the volume since: whoever operates the console removes its folder under `products/`, and it is fetched again, with nothing started anew.
The digest is read once for the process.
Before every call after that the command's size and when it was written are held to what they were: where either is another its digest is read again, and where it is gone it is fetched.
A run that is told to end while the command is fetched ends there, with nothing written of it and no session made; the fetch goes on for whoever else needs it.

## A call of the product

Each call is on its own: a folder made for it, readable by the console's user alone and removed after it, with a home in it for the product, a folder for what does not last and an empty one to work in.
Its environment is built from nothing and holds the names of those, where the system keeps its programs, the language and the file of the authorities to trust: no variable of the console's reaches a product.
The folder the calls' folders stand in cannot be listed, and no call is handed a name of another's.
Every call runs as the console's own user, so this keeps a product from meeting what is another's and would not keep out one that went looking: what may run at all is held to a digest for that ([above](#the-products-command)), and an agent whose product works elsewhere does no work here.

- **How many at once**: `RUNNER_CALLS_AT_ONCE`, eight unless said, and `RUNNER_CALLS_A_WORKSPACE` of one workspace, four unless said.
  The others wait in the order they came; turns, which last, leave one place to the calls that hand a message over, of all there are and of a workspace's own, where there is more than one.
  A call's time to answer begins as its process does: one that waits for its place is not given up for it, and one ended before it had one sent nothing, which is certain.
- **What a product says of itself**, its version and its models, is asked once for the process, in a home nobody is signed in in.

## What was seen run and what was not

- Seen, in tests over a real database: the role with the lock, two processes of it, accounts of two workspaces, the package's runner and drivers, with stand-ins that refuse what the real commands refuse in their own words.
- Seen with the real files: the four packages the console's code names were fetched as data, and their digests are the registry's own.
- Seen with the real commands (0.180.0-alpha.5.1 of Codex, 2.1.358 of Claude Code), on Linux in the image's own base, fetched to a folder and started there by the role's code as the image's user: what `codex login --device-auth` and `claude auth login --claudeai` print up to where a person would sign in, and what the second says of a code cut short and of one that is nobody's.
  And, with invented files and no network, which of them `codex login status` and `claude auth status` take for a sign-in.
  Waiting for a person, the first held 60 MB and the second 100 MB.
- Seen with real accounts (2026-12-31), one of each product, run by a console on Linux with 0.180.0 of Codex: a sign-in of each linked by a person, an environment made as the page leads, the desk written and pushed by the agent there, words taken and answered.
  Asked to move to a machine, each got ready by itself within two minutes: it pushed a note of what should last, and said what it brought and what stays.
  The console had neither a login nor a machine for them, said so, and the move was called off.
- All that was never seen of an account in the cloud stands in one place: [what-was-not-seen-run-yet.md](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).
