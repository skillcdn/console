# Setting a machine up

A page of [the command line's specification](../cli.md), which says what holds for every command.

`console agent setup --console <origin> --code <code>` makes a machine an agent account's ([ADR-0088](../../adr/agent-accounts.md)), from the line of its invitation, in the agent's own OS account and with no administrator's rights.
It prints the guide first, the part of whoever prepares the machine and no more, without the line it was run from: what the agent does when it starts is its first task, read in its own session, and is whole on the guide's page and in `--json`.
After the guide:

1. **It looks at the machine** ([ADR-0140](../../adr/agent-accounts.md)), before anyone is asked to sign in: git, asked for its version, on macOS only once `xcode-select -p` says the Command Line Tools are there, since without them `git` opens a window;
   the command of the agent's product, asked for its version: the one `--driver <name>` names; with none named, the one the account's settings name, which the invitation's code answers; and where they name none, `claude` then `codex`, the first that answers (a driver whose product's command the desk names, `acp`, is not looked for);
   and for a product its driver starts with a browser, the agent's browser ([ADR-0151](../../adr/agent-browser.md)):
   Google Chrome where the program that starts it with no window looks for it (`/Applications` on macOS, the folders of programs on Windows, `/opt/google/chrome` on Linux), and that program, `chrome-devtools-mcp`, asked for its version, through `cmd /c` on Windows;
   where it does not answer, the line says what installs it and that it runs on Node.js 20.19, 22.12 or later, since under an older one it is installed and still does not answer;
   where it answers a version older than 0.23.0, the first that knows the words it is started with, the line says so and that Node.js is updated first, since that is what npm installs under an older one when the program is asked for by its name alone.
   `--browser chrome` looks for the product's own browser tool instead: Google Chrome wherever a person keeps it, an OS account's own Applications on macOS and a command of its name on Linux among it.
   `--no-browser` says the agent signs in at no page, and nothing of a browser is looked for; `--browser` with a name that is neither `headless` nor `chrome`, or beside `--no-browser`, is refused, exit 2.
   Whatever is missing is listed at once, each with what installs it, and the command ends there, exit 1, with nothing signed in, written or run.
   Where it is the product the account's settings name, there are two ways on and it says both: install it, or run the line again with `--driver` for another, one that is on the machine named with it.
   Where nothing is, it says what it found, and in a line each what it could not see or does not give: the browser's extension where `--browser chrome` named that tool, whether the product is signed in, and that a product has no browser of the kind asked for, as Codex has no browser tool of its own.
   Where the OS account is root it says that in a line too, and goes on: an agent is given an OS account of its own, and a runner of root's says the system's own work and memory as the account's ([What the machine and its processes use](../runner/sign-in-machine-and-chat.md#what-the-machine-and-its-processes-use)).
2. **It signs the command in as the account.**
   A connection that asks to be the account itself ([Signing in](signing-in.md#signed-in-as-the-account-itself)), named `console as <OS account> on <machine>`, which is what the account's page shows beside the session.
   The command opens the page in the machine's browser, only where its address is the console's own, prints the address and the code, and waits for the account, signed in there, to say that the command is it.
   It says that the page is opened only where the program that opens one ended well, and on a Mac only where the account has a session at the machine's screen, which it has where it owns `/dev/console`:
   inside a daemon, or in a shell of an account nobody is logged in as, `open` ends well and opens nothing, so there the command runs nothing and says to open the address, as on a machine without a screen.
   It then asks the console who it is: anyone but the invited account, a person who answered by mistake say, and the command gives that sign-in up at the console, keeps nothing and sets nothing up.
   A command that is the account's already signs in again nowhere.
   What it keeps is the account's session, and either way this console is the default of the OS account from then on.
3. **It settles the desk**: `--desk <dir>`, else this directory where it holds a `runner.json`, else `desk` in the OS account's home.
   First it settles the account's product, which is its setting and no word of the desk ([ADR-0385](../../adr/agent-settings.md)): the one `--driver` names is put in place of another the console keeps, and a line says from which, to which, and that a runner of the account on another machine takes it as well; with none named, the product found is said where the settings name none.
   What was found is not said over a desk that was there and whose file the console has not taken: that file says what the account ran in.
   Nor over a word of the settings that is there and does not read, which a later version wrote: the command says so, and `--driver` names the product all the same.
   Where the console does not take the change, the command says what it answered and ends, with nothing more set up.
   A desk that is there, with a `runner.json` or an `AGENTS.md`, is left as it is.
   Else, where the workspace's git host says where a desk is cloned from (`https://github.com/<account>/desk.git` for `github`) and the account keeps the secret `git.token`, which is an account that pushed a desk before, the desk is cloned:
   `git clone` is run with the token in its environment, answered by a credential helper named in the environment too, for the remote's own origin and no other host, so that the token is on no command line and in no file; a clone that fails stops the setup, and `--new-desk` begins a new desk instead.
   For `gitlab` the address is `https://<host>/<account>/desk.git`, or, for the account the host has for a machine (`form` is `service`), which has no place of its own there, a project of the organization's group, `https://<host>/<group>/<handle>-desk.git`.
   Otherwise the template is written ([runner.md](../runner/the-desk.md)), over no file that is there, its `runner.json` naming the browser looked for and found, `"browser": "headless"` or, where `--browser chrome` said so, `"browser": "chrome"`, and `"browser": "none"` where `--no-browser` said that;
   `"browser": "none"` too where the product is started with no browser of the kind asked for, since a desk that said nothing would mean the one with no window;
   and for a product the setup looks for no browser of, behind `acp`, no `browser` at all.
   Under a driver whose product works on its provider's machines, `claude-cloud` and `codex-cloud`, the template is that of a desk away, a file more ([runner/the-desk.md](../runner/the-desk.md)), and the setup says in a line what a person does next:
   push the desk to its git host, make the environment at the product's page as the desk's `README.md` says, and name in the account's settings what the driver takes of it, `cloud.session` under `claude-cloud` and `cloud.environment` under `codex-cloud`.
   Where the folder holds a `.claude/settings.json` of its own, that file is left as it is, and the setup says that the hook which reports a turn is not in it and what to add.
   A desk it wrote or cloned is then made a repository where it is none (`git init`) and given, in its own configuration and for the origin of the workspace's git host alone, an empty credential helper followed by one that asks this command for the secret `git.token` (`<runtime> <command> secret git.token --url <origin> --account <login>`):
   the agent's own pushes are handed the token from its store, and the machine's helpers, a keychain among them, are left out.
   A desk that was there is given none, and is made no repository.
   Where its configuration holds, for that origin, a helper a setup wrote before, the same to the letter but for how the command is started, the console's address and the login, that line is written again as the command is started now, in its place and once, and the setup says so.
   Every other value of the key stays as it is and in its order: a helper of the account's own making, one that reads the same secret otherwise among them, and the machine's.
4. **It writes the service that keeps the runner running**, by the module of the platform, `launchd` on macOS, `systemd-user` on Linux and `task-scheduler` on Windows ([runner.md](../runner/the-service.md)): the runner started as this command was, `runner --url <origin> --account <login>`, in the desk.
   It loads it and looks for half a minute whether the runner is heard from, then says the machine, the operating system and the OS account as the runner said them, or where the runner's own lines are.
   Where a step of the module may fail and did, lingering on Linux that a system keeps for an administrator, it says what is left to do and goes on.
   On a platform without a module, and with `--no-service`, it writes none and says how the runner is started by hand: a line for a shell, the desk and the login quoted in it where they hold anything a shell reads as more than a word.
   `--service <name>` names the service to write, one the command has for the machine's platform: a name that is none of them, or one beside `--no-service`, is a misuse (2) that says the ones there are, before anyone is asked to sign in.
   On macOS it is how `launchd-daemon` is written ([ADR-0189](../../adr/runner-service.md), [runner.md](../runner/the-service.md)), which starts the runner with the machine, as the OS account and with nobody logged in, and which a setup writes only so.
   The command writes that service's unit in the account's home, runs nothing, and prints the one line an administrator of the machine runs once, in a shell of their own and never from a session of the account's own, which the line would end:
   it names the account beside the line, and says that the line's last words tell whether the runner runs; where the machine reads an older unit, it says too that the runner goes on with that one until then.
   The line is plain commands, for a person or an agent account that administers the machine to run ([runner.md](../runner/the-service.md)).
   The command reads the file the system loads the daemon from, and prints the line for as long as that file does not hold what it wrote.
   Then it says what a runner in no login is without, a screen and a keychain a login unlocks, and how the product is signed in all the same:
   for Claude Code, by the account's secret `claude.token`, which the account's settings hand the product as `CLAUDE_CODE_OAUTH_TOKEN`, which a person makes in a terminal of the OS account (`claude setup-token`) and puts in on the account's page, under Settings;
   where the settings name none, the line that would, `console agent settings --set secrets.env.CLAUDE_CODE_OAUTH_TOKEN=claude.token`; for another product, that its own documentation says.
   It looks for the runner all the same, says that it starts once the line was run where it is not heard from, and hands over without waiting for a session.
   Where a service was written and could not be loaded, and the OS account does not own the Mac's screen (`/dev/console`), so that it has no login to load a launch agent into, the failure names the service that needs none with its whole line,
   `console agent setup --refresh --service launchd-daemon` in the desk and then the line that prints, an administrator's ([ADR-0292](../../adr/runner-service.md)); nothing of that service is written unasked.
5. **It hands over.**
   Where the runner is heard from, it looks for a minute whether a session has begun (`runner.session` of `GET /api/v1/agents/<handle>`), and says: that one has, or that one begins when something wakes the agent; the address of the account's page;
   a task for the account's setup, `Set up @<handle>`, by its number and its address, where its plate holds one (`GET /api/v1/work`), as it does for an account a console before 0.6.4 made, which wrote one; that the machine's part ends there and the rest is the agent's own; how to tell the agent what changed on the machine afterwards, `console agent wake me`;
   and what it knows of sleep: on macOS, where the system can be asked (`pmset -g assertions`), that the runner holds the machine awake or that it does not; elsewhere, that the runner asks the system to and where its own lines say whether that holds; with what is left to whoever keeps the machine.
   On macOS it then says what leaves an agent unheard once nobody is at the machine, each in a line, with what to change and what the change costs.
   First, under `launchd`, a logout ([ADR-0292](../../adr/runner-service.md)):
   the runner is kept in the account's login, a logout or a restart of what draws the screen ends every login and the runner with it, macOS logs an account in by itself only when the machine starts, and the machine's own service outlives every login,
   said with its whole line, `console agent setup --refresh --service launchd-daemon` in the desk and then the line that prints, and with its cost, no window on the screen and no keychain a login unlocks; where the screen is another account's, that the account is not logged in at it now.
   Then it reads the settings, as any account may read them and changing none: a sleep when idle and a power failure the machine does not start after (`pmset -g`);
   a restart the OS account is not logged in after, since its service runs while it is logged in, where FileVault is on (`fdesetup status`), which logs no account in by itself and is given up only at the cost of a disk anyone who takes it reads,
   or where the one automatic login macOS has is nobody's or another account's (`autoLoginUser` of the login window's preferences), as on a machine several agents share; and, where the account is not logged in by itself, updates of macOS that install themselves and restart for it.
   Under a service that starts the runner with the machine (`launchd-daemon`), nothing is read or said of a login: a restart stands in the way only where FileVault is on, since the disk then waits to be unlocked at the machine, by whoever may, and so do the updates that restart such a machine.
   A setting that does not answer is not spoken of.
   The last line, on macOS, Linux and Windows, names the one page of the skill running-an-agent for the machine's system, `references/on-a-mac.md`, `on-linux.md` or `on-windows.md`: what a restart and a lost login do there, said once here and in no session.

**How the command is started** is written in two places, the helper of the desk's git and the service: its runtime, then its own file, each by a whole path.
The runtime says of itself where its file is, and a command the link it was started by, which may be one shell's own.
The runtime is named as the `PATH` names it: by its own name in the first folder of the `PATH` the command was started with that leads to the very program that runs, every link followed.
A runtime kept in a folder of its version behind a link that stays, `~/.local/node` for `~/.local/node-v24.1.0` say, is so written by the link, and both places go on working, untouched, once the runtime is updated and the old folder removed; what the runtime says of itself (`process.execPath`) is that folder.
Where no folder of the `PATH` leads to it, a command started by a whole path or through a program that stands in for the runtime, the runtime is named by where it is, as it is on a system that keeps it behind no link, where both names are one.
A folder for temporary files, the system's own or the one `XDG_RUNTIME_DIR` names, is passed over: a link there is one shell's own and gone before the folder it leads to.
A service that is there goes on with the link its own `PATH` has to the runtime, where it has one, so that a link another shell was given changes nothing in it.
The command's own file is named after the runtime: in the folder the runtime is named in, where that leads to it too, as npm has it with a runtime of a version, else in the first folder of the `PATH` that does, and else as it was started.
In a service it goes with the runtime to the link its `PATH` has, on Windows as well, where npm starts a command by its package's file under that folder.
A machine whose files name the folder of a version is put right by `console agent setup --refresh`, the service and the desk's git alike.

`--refresh` derives a machine again, changes no product and takes no `--driver`: a desk that is there, with a `runner.json` or an `AGENTS.md`, is left as it is, its `AGENTS.md` too, whatever the template says by now, but for the line of its git a setup wrote (point 3), and one that is not is settled as above;
the service's files are written again where they changed, with the `PATH` the service has and what is new in the command's own ([runner/the-service.md](../runner/the-service.md)), and the services are printed as they are now, for the agent to put its own `AGENTS.md` right.
It runs none of the commands that load the service and unloads nothing, since it may be running under the runner it would end: what it wrote is read when the service is next loaded.
The service it writes is the one the account is kept by: a service written only where it is named, `launchd-daemon`, is that where its file is in the account's home, so that an account moved to it is not written a launch agent again; `--service <name>` names another, which is how an account moves.
Where the service leaves a line to an administrator, a refresh prints it while the file the system reads does not hold what was written, and says that nothing is left to do once it does.
Where the system reads a file only once it is told to and telling it ends nothing, as on Linux and on Windows, a refresh that wrote one tells it ([runner.md](../runner/the-service.md)).
