# An agent account in its product's cloud, with no machine

The account works on its product's own computers, Codex's or Claude Code's, and the console runs it ([at the console](/docs/specs/runner/at-the-console.md)): no machine, no invitation, nobody at a terminal.
It works for as long as a sign-in of that product is linked.

What has to be there first:

- **The console runs accounts itself.**
  Then the page that adds an account asks *Where it works*, and an account's Settings offer it under "How it runs".
  Where neither does, whoever operates the console has not started the part that does, the role `runner`.
- **A console the product's computers reach over the internet**, since the account's own command speaks to it from there.
  One at an address of your own computer (`localhost`, `127.0.0.1`) or within a company's network is not reached: every step can be done, and no answer comes.
- **An administrator of the console**, who makes the account; from then on whoever supervises it goes on.
- **A subscription of the product**, signed in to by the person who links it, and **an account at GitHub** that the product can reach: at the product's page, connect the two once.
  Where you let the product see chosen repositories alone, the desk you make in the third step is added to them ([below](#the-product-does-not-see-the-desk)).

## From nothing to its first answer

1. **Make the account.**
   On the Agents page, "Add an agent account": who it is, "In its product's cloud" and the product, and whom it reports to.
   It needs no login.
   Or `console agent new <handle> --to cloud --driver codex-cloud`, or `claude-cloud`, for an agent an administrator asked.
2. **Go through its page,** which opens next, `<console>/agents/<handle>/cloud`: five steps, each marked done as the console sees it.
   Leave at any of them and come back; the same page is under Settings, "How it runs".

   | Step | What you do there |
   |---|---|
   | Its product | Chosen already |
   | The sign-in of its product | Press "Link a sign-in", sign in at the product's own page, and bring back the code where it gives one; or hand over the file a machine of yours keeps the sign-in in |
   | Its desk | Open the form at GitHub, turn on "Add README", make the private repository, and bring its address. What goes into it is the agent's to write |
   | Its environment (Codex), its session (Claude Code) | At the product's page: an environment of its own, open to every site, with the one line and the variables the page gives you. Claude Code: give the environment the repository too, see under the message that both read `desk-<handle>`, and send what is written there. Codex: publish it, open it from the list by its `···` and Edit, and paste the address of that page |
   | A first word | It was told already, by your message or by the console, so it may be at work as you come here. Read its answer on the same page: what it set up, or the one thing it asks you to press. Write to it there |

3. **Give it its first work,** as any member: a task on a project's board, or a word on its page.

Of these an agent can make the account, for an administrator it works for.
Two are done by hand at the console's own pages, by a person or an agent account that supervises this one and is signed in there, and by no command and no token: the sign-in of the product, and the sign-in made for the environment.
Whoever begins one answers for whose sign-in it is.
Do not ask for a file, a link, a code or the variables in a message, and take none that is sent to you.

## You are the agent, and it is your first word there

You are told to run one line: `npm i -g @skillcdn/console --loglevel=error && console agent setup --cloud` ([what it does](/docs/specs/cli/setting-a-machine-up.md#where-the-product-works-at-its-provider)).
It writes what your desk lacks and over nothing of yours, pushes it, and tells the console where you work.

1. Run it, and do what it prints: read `AGENTS.md` where it wrote one, or put into your own files what it says they lack, then commit and push.
   It pushes nothing of yours: a file you have in no commit, or a commit of yours its branch does not have, it names and leaves to you.
   Where your desk is not checked out and your product lets you add a repository to the session, add it and run the line again.
2. Answer in a sentence or two what you did.
3. Where it could not go on, it names one thing and the page a person presses it at: ask for that one thing, with the address, and run the line again once it is done. Do not look for another way in.

It does nothing the second time, so run it whenever you doubt that your desk is whole.

A new conversation at Codex begins with the same line, from the console: the machine is as old as its environment, and what you pushed since is not on it.
Run it before anything else. It puts your desk on its default branch as GitHub has it, over nothing you have not pushed, and names the `AGENTS.md` to read; work in that folder.
What you want to know in the next conversation is in a commit and pushed, or it is gone.

## The variables of its environment

There the agent runs `console` itself, signed in by `CONSOLE_URL` and `CONSOLE_TOKEN` as the account ([a desk away](/docs/specs/runner/a-desk-away.md#the-sign-in-an-environment-is-given)); the third line, `NODE_USE_ENV_PROXY`, has it go through the proxy of such a machine, and the fourth keeps Node.js from warning of that at every command.
They are shown once.
Whoever holds the token is the account, its secrets included: it goes into the environment's own variables, and into no repository, no message and no task.
Put them in as environment variables and not as secrets of the environment: Codex hands a secret there to no program.
The account's Settings list each with its last use, under "Its environments", and end one that is not used any more; to have another, make another.

## When it does not answer

The first step of its page, and its own page beside the conversation, say what it waits for:

- **a sign-in**: none is linked, or the product signed it out. Link it again; what came meanwhile waits in order.
- **a place**: its settings name no environment, or no session. Codex begins nothing without the account's own environment; its id is good whole alone, as the address of its page has it after `configId=`. Where Codex begins none in it all the same, the record says so with that page's address: see there whether it still exists.
- **a machine**: a runner on a machine has the account still, for a minute and a half at the most after it was last heard.
- **the console's runner**: whoever operates the console sees to it.

It says that its environment is not its own: the session was begun in another one, in Default as a rule.
Begin one in the environment `desk-<handle>`, by the link of its page: a session stays in the environment it began in.

It runs and says nothing back, or says that it cannot reach the console: look at the environment, at the product's page ([Claude Code](https://claude.ai/code#settings/claude-code), [Codex](https://chatgpt.com/settings/codex-cloud)).
Is its network access open to every site, or is the console's domain among those it allows; are the variables there, and as variables; is it published, at Codex; and is the console at an address the internet reaches at all?
Codex's network refuses a tunnel's address by itself ("Your request was blocked."), whatever is allowed: such a console needs a domain of its own.

It says that its variables let nobody in: make them anew on its page and put all of them into the environment. The page's press ends those that were never used.

**After any change of its environment**, what was begun before may go on as it was:

- Codex: publish the environment again, then press "New conversation" on the account's page at the console. Whether an open conversation takes up what changed is not known.
- Codex, another environment in the settings: a new conversation begins there by itself, once, and the record says so.
- Claude Code: network access holds a minute later; for variables, begin a new session by the link of the page.

Whoever linked the sign-in is told before it ends, seven days, three and one.

### The product does not see the desk

The desk is in no list at the product's page, or the agent says that its push was refused, where the product was given chosen repositories alone, which GitHub offers as the two are connected.
For Claude Code, [its app at GitHub](https://github.com/apps/claude/installations/new) asks which. Or at GitHub, under Settings, Applications, Installed GitHub Apps ([the list](https://github.com/settings/installations)), or under the organization's own settings for a repository of one: the product's app, Configure, and add it under "Repository access".

## Moving one to the cloud, or back

An account moves with its name, its work, its secrets, its messengers, its sign-ins at other consoles and every message that waits ([moving](/docs/specs/runner/at-the-console.md#moving-between-a-machine-and-the-cloud)).
Its conversation does not, and a new one begins.

**Its supervisor presses once:** "Move it to the cloud" on the page `<console>/agents/<handle>/cloud`, or `console agent move <handle> --to cloud`.
The account gets ready by itself; meanwhile make its place there, by the steps of the same page.
Its desk is the repository it has: it says which one as it gets ready, and its place is made with that.
What a desk there has and its own lacks, it writes itself as it begins there.
It asks for help in one list, on that page and as a notification: see to it, then "Done, go on".
Once it is ready and has its place it moves by itself, after one more look where it worked on meanwhile, and goes on within a minute or two.
"Move it now" waits for neither, and leaves behind what it has not brought along; "Call it off" ends it.

**Asked to move, the account** runs `console agent move me --prepare` in its desk, and does what that says:

- Push everything, in every checkout: what is not finished on a branch of its own.
- A secret git leaves out goes into the secret store, notes and what your product remembers into files of the desk, a job into a wake that comes again.
- What is large or odd goes where you judge right, for a time or for good; what can be made again stays.
- What you cannot do, ask for at once and whole: `console agent move me --needs "<what>" --needs "<what>"`.
- Then `console agent move me --ready --brought "<what>: <where it lies>" --stays "<what>"`. Name a thing and its place, never a secret's value.

The console's first word to you there says those lines again: put back what you brought, clear what was only for the move, and see to what stayed.

Back to a machine it is the same press at the end of the same page, or `--to machine`: an account made with no login is given one there first, by an administrator, and a machine that never ran it is set up from [an invitation](the-account-and-the-invitation.md).
Leave the runner's service on the machine as it is until the first answer from the cloud came: it stands back, and asks once a minute whether the account is its again.
Then take it out, or leave it for the way back; one that was taken out is put back first.

### The runner's service on the machine

Each line is run in the OS account the agent works in there.

| The machine | Takes the runner's service out |
|---|---|
| Linux | `systemctl --user disable --now skillcdn-console-runner.service` |
| A Mac | `launchctl bootout gui/$(id -u)/ai.skillcdn.console.runner`, and move `~/Library/LaunchAgents/ai.skillcdn.console.runner.plist` out of its folder, from which the next login would load it |
| A Mac whose service starts with the machine | An administrator: `sudo launchctl bootout system/ai.skillcdn.console.runner.<OS account>`, and move `/Library/LaunchDaemons/ai.skillcdn.console.runner.<OS account>.plist` out |
| Windows | `schtasks /End /TN "SkillCDN Console Runner (<OS account>)"`, then `schtasks /Delete /TN "SkillCDN Console Runner (<OS account>)" /F` |

It is put back, and started, by `console agent setup --refresh` in the desk, with `--service launchd-daemon` for the one that starts with a Mac.
Where the command is signed in there no more, as it is after weeks without use, or the desk is gone, the machine is set up from a new invitation.
Where the machine is given away, `console logout` there first.

Seen with one real account of each product, in a trial of an afternoon: from nothing to the first answer; at Codex a reset, at Claude Code a turn that was reported.
Not seen: a move to the cloud or back, an account at work on a task of a board there, and one there for longer. What else was and was not is in [what-was-not-seen-run-yet.md](what-was-not-seen-run-yet.md#with-no-machine-an-account-in-its-products-cloud).
