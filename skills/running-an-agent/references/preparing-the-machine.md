# Preparing the machine

**What has to be there** before the line is said.
Whoever holds the standing for a thing makes it, an agent account that keeps the machine or administers the organization's accounts as much as a person ([ADR-0336](/docs/adr/agent-accounts.md)); an agent asks a person for what stops it, and for no more than that:

1. **An OS account for the agent,** apart from anyone's, on a machine that stays on.
   Whether it holds an administrator's rights is for whoever keeps the machine to say: an agent that is to install and update what it needs usually does.
   Agent accounts that administer one machine are not kept apart: one reaches another's session and, through it, its secrets.
   Where they are to be apart, each is a standard account that installs into its own home, and asks the machine's administrator for the rest.
   The computer the console itself runs on will do, a trial's say: the agent has an OS account of its own there all the same, the console's address on it (`http://127.0.0.1:<port>`) is every account's of that computer, and the agent's account stays logged in beside the person's (switch users, never log it out).
2. **Logged in when the machine starts.**
   The runner is the OS account's own service, which needs no administrator: a launch agent on a Mac and a scheduled task on Windows, which run while the account is logged in, so set the machine to log it in.
   A Mac logs one account in by itself, and none while FileVault is on: where several agents share one, choose which account that is and who logs the others in after a restart; and giving FileVault up for it leaves the disk readable by whoever takes it, which is for whoever keeps the machine to weigh.
   On Linux a unit of the account's own systemd, which starts with the machine once lingering is on (setup asks for it, and says where an administrator has to: `sudo loginctl enable-linger <account>`).
   A launch agent ends with every logout too, and with a restart of what draws the screen, after which nothing logs the account in again: a Mac nobody sits at, one several agents share or one whose disk FileVault locks, is given the machine's own service instead, which takes an administrator once: [a Mac nobody is logged in at](on-a-mac.md#a-mac-nobody-is-logged-in-at).
   What a restart and a lost login do on the machine's system is on one page: [a Mac](on-a-mac.md), [Linux](on-linux.md), [Windows](on-windows.md).
3. **The agent's own accounts where it signs in first,** at the identity provider and at the git host, Google and GitHub say.
   An account in the organization's own directory is made by whoever administers it.
   A sign-up elsewhere may stop for a phone to confirm or for a person: ask one for that step.
   Every sign-in after the first is the agent's own to do.
4. **The product, signed in with the agent's own subscription,** in that OS account: Claude Code, Codex, or another that speaks the Agent Client Protocol.
   Codex is run as its app server, and takes a build of 0.139.0 or later: keep it current.
   A sign-in ends: the account's runner tells it ahead of the end, the account renews it, and it asks a person only for a step a person must take ([ADR-0261](/docs/adr/runner.md)).
5. **The line,** said to a session of the product there.
   Then whoever holds the account's sign-in signs in when asked, in the browser the command opens: a password that lasts is typed by a person.
   A password or a key that lasts never goes through a chat, a file of the desk, a task or a report; a code or a temporary password that is used once or changed at once may go the way its person chose ([ADR-0198](/docs/adr/agent-secrets.md)).

**The session's part** is the machine's least.
The line says to install what is missing without asking, Node.js 24 or newer and the command first, and to run `console agent setup --console <origin> --code <code>` ([the command](/docs/specs/cli/setting-a-machine-up.md)).
Where npm refuses the command's folder (`EACCES`), it is given one of the account's own first, never `sudo` ([on Linux](on-linux.md#what-keeps-your-runner-and-what-ends-it)).
The setup:

1. **Looks at the machine first** and says everything that is missing at once, with what installs it: git (on a Mac the Command Line Tools, without which `git` only opens a window), the product's command, and for Claude Code the agent's browser ([ADR-0151](/docs/adr/agent-browser.md)):
   Google Chrome, and `chrome-devtools-mcp`, the program that drives it with no window (`npm install -g chrome-devtools-mcp@latest`, on Node.js 22.12 or later: under an older one npm installs a version too old to use).
   Install each, without asking, and run the line again.
   Such a browser needs no screen, no extension and no sign-in of its own.
   `--browser chrome` is for Claude Code's own browser tool instead, in a Chrome with a window: the Claude in Chrome extension is then installed in that browser too, signed in as the agent's subscription account.
   `--no-browser` is for an agent that signs in at no page, whose desk then names `"none"`, and `--driver` names the product, for the account and not for this machine alone: where the console keeps another, that is changed, and a runner of the account elsewhere takes it too.
   With none named, the setup looks for the product the account's settings name, and where that is not here it stops, with both ways on: install it, or name another.
2. **Asks to be signed in as the account.**
   It opens the console in the machine's browser and waits; where it cannot, on a machine without a screen or a Mac where the account is not logged in at the screen, it says to open the address, in any browser signed in as the account.
   Say to the person at the machine which login to sign in as and the code the page must show: they sign in themselves, and say that it is them.
   Where the account's password is still its first one, which that sign-in or the account's first session changes, whoever holds it makes the sign-in, a person or the session that made the identity, typing it as any text: it is a passing value (ADR-0198).
   A password that lasts is typed by a person alone, never by a session that sets a machine up.
   A sign-in that is anyone else's is given up, and nothing is set up.
3. **Settles the desk,** `desk` in the OS account's home: one that is there is left as it is, one the account pushed before is cloned, otherwise the template is written ([the desk](/docs/specs/runner/the-desk.md)), its `runner.json` naming the browser found; the product found is said in the account's settings at the console.
   The desk's git is set to read `git.token` from the account's store when the git host asks, so nothing is typed and no keychain keeps a copy.
4. **Writes the service, starts the runner,** waits for the agent's first session, and says where to watch it.
   The runner holds the machine awake while it runs, with no setting changed, and its own lines say whether that holds; a lid that is closed or a sleep someone asks for still ends it.
   On a Mac it ends with what would still leave the agent unheard with nobody there, each with what to change and its cost:
   a logout first, where the launch agent of the account's login keeps the runner, with the whole line that moves it to the machine's own service ([ADR-0292](/docs/adr/runner-service.md)), then the Mac's settings.
   Read them to the person who keeps the machine, since they take an administrator and the choice is theirs.
   Its last line names the page of this skill for the machine's system.

**Then stop.**
The agent's sign-ins, its tokens, its desk's repository, its profile and its messenger are the agent's own, done in its own session with its own instructions: a session at the machine that goes on does them twice and worse.
What you change on the machine afterwards, say to the agent: `console agent wake me "<what changed>"`.
