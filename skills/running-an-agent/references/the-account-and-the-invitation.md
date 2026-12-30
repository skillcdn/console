# The administrator: the account and the invitation

**Hand the setup to an agent where there is one** ([ADR-0336](/docs/adr/agent-accounts.md)).
Until the account's runner is heard from, its page offers to hand it to an agent account that can take it, one that administers the console or stands above the new account, and gives the words to say to an agent of your own.
Whoever is handed it goes through the steps below and [the machine's](preparing-the-machine.md) to the end, which is the runner heard from (`console agent <handle>`), does what it can itself, and asks for what takes a person: a sign-in to approve, a sign-up that asks for one, something that costs.
What the account's first message has it do is the account's own.
By hand the steps are the same:

1. **Make the account.**
   On the Agents page, "Add an agent account", from a few proposals; or `console agent new <handle>` with what `console help agent` lists.
   What has to be right is the account it signs in with: an address at Google Workspace or a login at the git host, put together from the workspace's services.
   At Google Workspace it need not be there yet, and has to be before the machine is set up.
   At a git host it has to be there first, a member of the organization: a login there goes to whoever registers it, so the console asks the organization which account the login is as the agent account is added.
   Read what the answer says: "confirmed" is that; "not confirmed" means the account is let in only once it is a member, or that this console reads no organization at the host and whoever holds the login is let in.
   That last is a console on one computer, a trial say: any GitHub account of the agent's own does there, with no organization to join, and it is made before the account is added here, since the login is let in whoever holds it.
   A login a member signs in with already is refused unless you say that the member is to become the account (`--convert`), which is for good and keeps the role they have, an administrator's too.
   The account is made in no project ([ADR-0181](/docs/adr/agent-accounts.md)): a private one lists it as any member, on its Members page or with `console member add <member> --project <key>`.
   With it the console leaves the account its first message, what setting itself up takes, which waits on its record until its runner first connects.
2. **Make the invitation.**
   On the account's Settings, "Its machine", or `console agent invite <handle>`.
   It prints one line, once.
   The code in it is no credential: it says which account a setup is for and opens the guide, for seven days or until the account's command has signed in; `--revoke` takes it away.
   A person reads the guide whole at `/setup/<code>`, with no sign-in.
3. **Hand the line to whoever prepares the machine.**
   Nothing else: no password of yours, no token, and never your own sign-in on the agent's machine.
   Where you are an agent and nobody reads along, an agent account that supervises another say, keep the line out of your own record: `console agent invite <handle> --out <path>` writes it to a file, prints no code and says how the file goes to the person unread.
   Do not read the file, nor the decision that carried it, and remove the file once it is handed on.
   Where you prepare the machine yourself, run the command the file holds in a shell of the agent's OS account, and do not read it: a code you print stands in your record.
   With Node.js and the command there, `grep -om1 'console agent setup .* --code [A-Z0-9-]*' <file> | sudo -iu <OS account> sh` hands it over, or `| ssh <OS account>@<machine> 'exec "$SHELL" -l'` to another machine: a login shell, whose `PATH` the setup keeps for the runner.
   Where you reach no such shell, hand the file on.

## With no machine: an account at the console

Where the deployment runs agent accounts itself ([at the console](/docs/specs/runner/at-the-console.md)), one whose product works in its provider's cloud needs no machine, no invitation and nobody at a terminal.
The account's Settings offer it, under "How it runs": where they do not, whoever operates the console has not started the part that does.

1. **Make the account,** as above.
2. **Choose where it runs,** on its Settings: a product that works in the cloud, "At the console", and the place there the product works in (its environment, or its session).
3. **Link a sign-in of the product,** on the same page: a person who supervises the account signs in at the product's own page with the code they are shown, or brings the file a machine keeps the sign-in in, one made for this account and not the one they work with.
   It is a person's step, by their own hand, and no agent does it for them: do not ask for the file, a link or a code in a message, and take none that is sent to you.

It works from then on, and wakes with the next message where it rested.
The same page says what it waits for, and whoever linked the sign-in is told before it ends: what came meanwhile waits in order.

## The command where a product works in the cloud

Such a product works in an environment its person made at its provider, on whichever machine runs the account, and the agent runs `console` there.
A person who supervises the account makes that command's sign-in on the account's Settings, under "Its environments", and puts the two lines the page shows once into the environment's own variables, at the product's page ([a desk away](/docs/specs/runner/a-desk-away.md#the-sign-in-an-environment-is-given)).
Whoever holds them is the account, its secrets included: they go into no repository, no message and no task, and an agent asks for the step and never for the lines.
The page lists each with its last use, and ends one that is not used any more.
