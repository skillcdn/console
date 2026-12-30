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
  Where you let the product see chosen repositories alone, the desk you make in the third step is added to them there.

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
   | Its desk | Open the form at GitHub, make the private repository, let the product see it ([below](#the-product-does-not-see-the-desk)), put the files the page gives you in as they are, and paste its address |
   | Its environment (Codex), its session (Claude Code) | At the product's page: the desk's repository, the install line, the two variables of a sign-in you make there and then, the domains it reaches. Then paste the address |
   | A first word | Write to it, and read its answer on the same page |

3. **Give it its first work,** as any member: a task on a project's board, or a word on its page.

Of these an agent can make the account, for an administrator it works for, and name the desk and the place in its settings (`console agent settings <handle> --set cloud.repository=<owner/name>`).
Two are done by hand at the console's own pages, by a person or an agent account that supervises this one and is signed in there, and by no command and no token: the sign-in of the product, and the sign-in made for the environment.
Whoever begins one answers for whose sign-in it is.
Do not ask for a file, a link, a code or the two lines in a message, and take none that is sent to you.

## The two lines of its environment

There the agent runs `console` itself, and the two lines are that command's sign-in as the account ([a desk away](/docs/specs/runner/a-desk-away.md#the-sign-in-an-environment-is-given)).
They are shown once.
Whoever holds them is the account, its secrets included: they go into the environment's own variables, and into no repository, no message and no task.
Put them in as environment variables and not as secrets of the environment: Codex hands a secret there to no program.
The account's Settings list each with its last use, under "Its environments", and end one that is not used any more; to have another, make another.

## When it does not answer

The first step of its page, and its own page beside the conversation, say what it waits for:

- **a sign-in**: none is linked, or the product signed it out. Link it again; what came meanwhile waits in order.
- **a place**: its settings name no environment, or no session.
- **a machine**: a runner on a machine has the account still, for a minute and a half at the most after it was last heard.
- **the console's runner**: whoever operates the console sees to it.

It runs and says nothing back, or says that it cannot reach the console: look at the environment, at the product's page.
Is it published, does the install script hold the line, are both variables there and as variables, is the console's address among the domains it reaches, and is it an address the internet reaches at all?
Whoever linked the sign-in is told before it ends, seven days, three and one.

### The product does not see the desk

The desk is in no list at the product's page where the product was given chosen repositories alone, which GitHub offers as the two are connected.
At GitHub, under Settings, Applications, Installed GitHub Apps ([the list](https://github.com/settings/installations)), or under the organization's own settings for a repository of one: the product's app, Configure, and add it under "Repository access".

## Moving one to the cloud, or back

An account moves with its name, its work, its secrets, its messengers and every message that waits ([moving](/docs/specs/runner/at-the-console.md#moving-between-a-machine-and-the-cloud)).
Its conversation does not, nor what stands on the machine alone; and another console it is signed in at from there wakes it in the cloud no more.

1. **Have it look first.** On its Settings, "Set it up in the cloud, step by step", the first step says what stays behind and tells the account to look; it runs `console agent move me --to cloud --check` at its desk, pushes what should come along and answers with what does not.
2. **Go through the same steps.** Its product and its desk stay; it goes on working where it is.
3. **Name the place and press "Move it there",** the fourth step. Its runner on the machine finishes the turn it is in and stands back; the console's own goes on within a minute or two.
   Leave the runner's service on the machine as it is until the first answer came: it stands back, and asks once a minute whether the account is its again. Then [take it out](#the-runners-service-on-the-machine), or leave it for the way back.

Back to a machine the way stands at the end of the same page: an account made with no login is given one there first, by an administrator, and a machine that never ran it is set up from [an invitation](the-account-and-the-invitation.md).
One whose service is still there goes on by itself within a minute; one whose service was taken out has it put back first.
`console agent move <handle> --to cloud|machine` does both for a supervisor, with `--check` to see before.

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

None of this was seen with a real account yet: what was and what was not is in [what-was-not-seen-run-yet.md](what-was-not-seen-run-yet.md#with-no-machine-an-account-in-its-products-cloud).
