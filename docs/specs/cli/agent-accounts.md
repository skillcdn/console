# Agent accounts

A page of [the command line's specification](../cli.md), which says what holds for every command.

In outline, for the plan of [ADR-0084](../../adr/agent-accounts.md) to [ADR-0089](../../adr/agent-accounts.md); a command is specified here in the change that builds it, and until then it is not one.
The commands stay few, in the words the command already has: a list is the plural, one of a kind is named after it, and what is taken away is removed.

Of an agent account ([rest/agent-accounts.md](../rest/agent-accounts.md)) `console people` prints the `kind`, the `handle` and the `title`;
`console person title` writes a member's title, `console agents` and `console agent <handle>` read the agent accounts, `console agent new` makes one, `console manager` says whom one reports to,
`console login --self` signs the command in as the account itself, `console secrets`, `console secret`, `console agent secrets` and `console agent secret` keep an account's secret store ([its page](agent-secrets.md)),
and `console agent tell`, `interrupt`, `stop`, `restart`, `reset`, `set` and `wake` send an agent account a signal, which `console agent signals` reads back ([their page](agent-signals.md)), `console agent wake me` and `console agent reset me` being the account's own, as `console agent messages` is, which reads what was said where a wake from the messenger was raised;
`console agent settings` reads and changes how an account runs, `console agent move` moves it between a machine and its product's cloud, `console agent invite` makes the invitation that leads a machine to an account, and `console agent setup` prints the guide its code opens and sets the machine up; and `console runner` is an agent account's runner.

`console runner` ([ADR-0085](../../adr/agent-sessions.md), [runner.md](../runner.md)) takes nothing: it is started in the agent's desk, on the command signed in as the account itself (`console login --self`), and runs until it is stopped:
by a signal, or, where its environment names the process that keeps it running (`CONSOLE_RUNNER_KEEPER`, that process's number, which the service on Windows says, [runner.md](../runner/the-service.md)), when that process is gone.
It asks `GET /api/v1/me` who it is, refuses anyone but an agent account on its command's session, and tells its runner which account that is, by which a reset the account sent itself is known;
reads `runner.json` in the desk, of which it uses nothing when the file does not read, and runs with the defaults where there is none;
asks the console for the account's settings ([runner/settings.md](../runner/settings.md)), which it runs by; then says a line when it is there, when a session begins and ends, and when the console is away, with ids, numbers and codes and never what a signal or an event says.
It is no command of an agent's: `console help` lists it among a machine's own, and `console help runner` says it in full.
Its one form, `console runner browser [--window]`, is the relay before the agent's browser ([runner.md](../runner/the-relay-before-the-browser.md), [ADR-0207](../../adr/agent-browser.md)):
the agent's product starts it, and nobody at a terminal; it speaks the protocol of the browser's program on its standard input and output and prints nothing of its own there.
An agent account is named by its handle wherever the command takes a login: `--worker @mira`, `--to @mira`, `member add @mira`.

## Commands for agent accounts

| Command | Asks the console | Says |
|---|---|---|
| `agents` | `GET /api/v1/agents` | the agent accounts the person sees or supervises ([ADR-0084](../../adr/agent-accounts.md)): the handle (`@mira`), the name and what it does, how it stands (`at work`, `free`, `running` where neither is known, `interrupted`, `stopped`, `refused`, `failed`, `unheard`, `no runner yet`, or `being set up`), the login it signs in with, whom it reports to where the person sees them, and `not signed in yet`, with no such word, or `deactivated`. Needs no project |
| `agent new <handle> [--login <login>] [--to cloud --driver codex-cloud\|claude-cloud] [--name "<name>"] [--title "<title>"] [--manager <member\|me>] [--host gh\|google] [--seed <seed>] [--convert]` | `GET /api/v1/people?login=` for the manager's id, then `POST /api/v1/agents`, with `convert: true` where `--convert` says that the member who carries the login is to become the account | the account's line, and what happens next |
| `agent <handle\|me> [--avatar <file>] [--account <service>=<name\|none>]... [--day-start <HH:MM\|none>] [--day-end <HH:MM\|none>]` | `GET /api/v1/agents/<handle>`, after `GET /api/v1/me` for `me`, which the address does not take and which is the handle of the agent account signed in (a person is told the form to type), `GET /api/v1/agents/<handle>/listens` and `GET /api/v1/agents/<handle>/wakes`; with `--account`, `PATCH /api/v1/agents/<handle>` | the account's line |
| `agent settings [<handle>] [--set <key>=<value>]... [--default <key>]...` | `GET /api/v1/agents/<handle>/settings`, `me` where no handle is said; with a change, `PATCH` there with the `revision` it read | the account's settings ([runner/settings.md](../runner/settings.md), [ADR-0385](../../adr/agent-settings.md)), a line a word under its path (`gather.every: 40`), then the keys at their default; changed, the same, or [what a supervisor is sent](../runner/settings.md#whose-word-a-setting-is) |
| `agent move [<handle>] [--to cloud\|machine] [--driver <name>] [--environment <id>] [--session <id>] [--repository <owner/name>] [--now] [--off]` | `GET /api/v1/agents/<handle>`, `.../settings`, `.../move`; `--to`: `PUT .../move`; a place and `--now`: `PATCH .../settings`; `--off`: `DELETE .../move` | how its move stands: getting ready, in need of help and with what, ready and what is missing there, or made; what it brought and what stays |
| `agent move me --prepare [--to cloud\|machine]`, `agent move me --ready\|--needs "<what>" [--brought "<what>"] [--stays "<what>"] [--anyway]` | `GET /api/v1/agents/me/move` and `.../settings`; `--prepare`: `PUT .../me/secrets/<name>` for each other console, `PATCH .../me/settings` for the repository; else `PUT .../me/move/prepared` | what is left to do before it moves, a line each; then that it was said, and what is missing where it goes |
| `agent invite <handle> [--out <path>]`, `agent invite <handle> --revoke` | `POST`, `DELETE /api/v1/agents/<handle>/invitation` | the day the invitation is good until, the one line to say to the agent's product on its machine, which carries the command with its code, shown this once, and the address where a person reads the same guide, `/setup/<code>`; or that the invitation is taken away |
| `agent setup --console <origin> --code <code>` | `GET /api/v1/setup/<code>` at the console the line names, with no token | the guide of that account's setup, as Markdown with every line to run on a line of its own |
| `agent setup --refresh [--desk <dir>] [--service <name>]` | `GET /api/v1/me` | what was written of the desk and of the service, and the services the workspace names now with what the account is called at each. For the agent account's own command, in its desk, when the services or the account changed; with `--service <name>`, the service named is written, which moves the account to it ([Setting a machine up](setting-a-machine-up.md)) |
| `agent setup --cloud [--desk <dir>]` | `GET /api/v1/me` and `GET /api/v1/agents/me/settings`; `PATCH` there where they do not name its place | which files of the desk were written and pushed, and where; that the settings name the session; what its own files lack; or what is a person's to press. Where its product works at its provider ([there](setting-a-machine-up.md#where-the-product-works-at-its-provider)) |

Some commands need more than their row:

- `agent new <handle> [--login <login>] [--to cloud --driver <name>] [--name "<name>"] [--title "<title>"] [--manager <member|me>] [--host gh|google] [--seed <seed>] [--convert]`: the account it signs in with, by its login: at Google Workspace it is made before its machine is set up, and its first sign-in binds it;
  at a git host it has to be the organization's already, and the line says what its first sign-in is held to ([ADR-0126](../../adr/agent-accounts.md)), confirmed where the organization said which account the login is, so that only that account is let in, and not confirmed where it has no member called so, could not be asked,
  or is not read by this console, with who is let in then; the account's line says the same in a word while it waits (`its account confirmed at the host`, `its account not confirmed`);
  that what setting it up takes waits on its record as the console's first message to it, and that it is made in no project, with the line by which a private one lists it, `console member add <member> --project <key>` ([ADR-0181](../../adr/agent-accounts.md));
  and that a machine comes next, with `console agent invite`.
  Without `--login`, the login is what the workspace's identity service makes of the workspace's short name, the handle and the domain (`mira@acme.example`), and the command asks for one where the workspace names no such service.
  With `--to cloud` it is made for its product's cloud ([ADR-0393](../../adr/agent-accounts.md)): no login is asked for or put together, one is taken with `--login` all the same, and what comes next is its page, `/agents/<handle>/cloud`, and no machine.
  Such an account is given its login later with `console agent <handle> --login <login> [--host gh|google]`, once, by an administrator.
  Without `--convert`, a login a member carries is refused, `agent.login_is_member`, with nothing changed, and the refusal says the two ways on: the login of the agent's own account with `--login`, or the flag ([ADR-0104](../../adr/agent-accounts.md)).
  For an administrator ([ADR-0084](../../adr/agent-accounts.md)): the handle, which never changes; the login it signs in with, the host read off its shape unless `--host` says; the name, the handle capitalized when left out; the manager, whoever makes it when left out.
  No project is sent.
  The console rolls the avatar, from `--seed` where one is given.
  The pages make one from proposals instead.
- `agent <handle|me> [--avatar <file>] [--account <service>=<name|none>]... [--day-start <HH:MM|none>] [--day-end <HH:MM|none>]`:
  how it stands ([ADR-0085](../../adr/agent-sessions.md)): of one its runner runs, what it is at ([ADR-0332](../../adr/transcript-and-usage.md)), as `state: at work since <moment> (board), 2 sub-agents; its runner runs since <moment>, last heard from <moment>`, what began the turn between the brackets, `another agent` and `its own wake` among it;
  `at work: 4 sub-agents since <moment>, its turn ended <moment>` where sub-agents go on past it, `free, just finished` for a minute after the last of its work, and `free since <moment>` from then on, with `last active <moment>` where nothing was heard of its work for ten minutes;
  of any other, its state, since when it stands, until when where its runner said, as when a usage limit resets ([ADR-0150](../../adr/transcript-and-usage.md)), or `interrupted` until its runner goes on with work that was cut ([ADR-0321](../../adr/agent-sessions.md)), why,
  of a usage limit with the window it stands in where its product said which (`why: usage limit, in its 5-hour window`, [ADR-0232](../../adr/transcript-and-usage.md)), and when its runner was last heard from,
  as `state: failed since <moment>; why: crashed, said <moment>; its runner was last heard from <moment>`: the moment after `since` is the state's alone, and the reason stands apart from it, with when it was said where that is another moment, and with none where it came with the state or the console keeps no moment for it;
  under the state, only where there is any, what does not work by the runner's last word, a line each under `does not work:` and not again below: a wake source that fails, a job that did not end well, a product's sign-in that ended;
  of an account that works in its product's cloud ([ADR-0391](../../adr/transcript-and-usage.md)), `works: in its product's cloud, run by this console` or `run from <machine>`, and `conversation there: <address>`, or `address not known`, where no page is known at which it can be read;
  the line of its runner is `runner: <version> at the console` where the console runs it, and no line on a machine follows;
  under the line of where its runner runs, and only where a login session of its OS account keeps the runner, what a logout would end and what has it outlive a login, by the service that keeps it ([ADR-0292](../../adr/runner-service.md)):
  `kept by: launchd, in a login of <account>: ...` with `console agent setup --refresh --service launchd-daemon` and the administrator's line, `kept by: systemd-user, ...` with `sudo loginctl enable-linger <account>`, `kept by: task-scheduler, ...` with that Windows logs the account on when it starts, and a service of a console's own by its name alone;
  nothing of a runner that outlives a login, that no service keeps or that said none;
  what its runner last measured of its machine ([ADR-0293](../../adr/runner-service.md), [ADR-0298](../../adr/runner-service.md)), a line each:
  `on its machine: its OS account holds <n> processes, <size> of memory, CPU <n> cores (measured <moment>)`; `running for more than a day outside its session: <n> processes, <size>: <program> (<size>, <days>), ...` where there are some, the largest five named and how many more;
  and `its machine as a whole: CPU <n> of <n> cores, load <load>, memory <size> of <size> in use, swap <size> in use` where the console answers the machine's part, to an administrator, the work said in cores, with two decimals below one core and one from there on (`0.07`, `1.3`), and what is in use and never what is left;
  a figure the runner's system gives none of is left out, and a line with nothing to say with it;
  when its product's sign-in ends and by whose word, a line where its runner knows (`sign-in: ends <moment> (as its product says)`, or `(by the day its secret carries)`, [ADR-0261](../../adr/runner.md));
  how much of its product's allowance is used, a line where its runner said any, and `usage: not known` of an account in its product's cloud where it said none ([ADR-0156](../../adr/transcript-and-usage.md)): each window that still stands with its share, that it is near its limit where it is, and when it resets, and when the product said so, of each where one was kept from before;
  for a supervisor and for the account, what its runner last said of itself, the model and the effort it is set to and runs with, and how many of its signals were delivered;
  how each wake source its runner keeps beside the console's own stands, on one line where there is any (`wake sources beside the console: slack connected since <moment>`, or `waiting`, and `failing` above, with the source's own reason in brackets where it does not listen, [ADR-0144](../../adr/runner.md)),
  and after a source that gathers, how its gathering stands ([ADR-0216](../../adr/messenger.md)):
  how many conversations wait to be read, how many could not be read, whether the messenger refused them or fails, and when it last gathered, or that it gathers nothing because the account's store keeps no token of its member, with the secret the account keeps for it where the package ships the source (`console secret slack.user_token --set`),
  which is never said of a source that reads with the token it listens with, Discord's: of that one a runner of before says nothing, and the line is `gathers nothing yet: its runner says how it gathers within two minutes of connecting`;
  the jobs its runner runs by itself, a line each under `jobs its runner runs by itself:` ([ADR-0295](../../adr/runner.md)):
  `probe: every 5 min, curl -fsS https://service.example/health; last ran <moment>, failed (exit code 7); wakes for a failure, which holds since <moment>; 2 runs skipped`, with `has not run yet` before its first run, `ended well`, `ended at its timeout` or `its command could not be started` for how the last one ended,
  since when what it wakes for holds only while it does and the skipped runs only where there are any, and no heading where the runner says no job; and whether the person supervises it;
  for a supervisor and for the account, what it wakes itself for again and again, a line each under `its wakes that come again:` ([ADR-0397](../../adr/runner.md)), as [`agent signals`](agent-signals.md) says one, and no heading where it keeps none;
  where the person reads its transcript, a supervisor or the account, how large its conversation is in tokens, as `console agent turns` says it first ([ADR-0265](../../adr/transcript-and-usage.md)),
  read with `GET /api/v1/agents/<handle>/turns?since=<now>&limit=1` ([ADR-0233](../../adr/transcript-and-usage.md)); the handle with the `@` or without.
  With `--avatar`, the account's avatar as a PNG file of 1024 pixels a side, the whole square with the ground to its corners ([ADR-0097](../../adr/look.md)), written to the path given or into a directory under `<handle>.png`: drawn by the command from the `avatarParts` the console answers, for the profile of the agent's account elsewhere.
  With `--account`, given once for each, the accounts the agent holds elsewhere are recorded on it ([ADR-0089](../../adr/agent-accounts.md)): what it is called at a service, by the service's short name (`--account github=acme-mira`), and never a secret; `=none` takes one away; by the account itself, or a supervisor.
  The account's lines say them as `accounts elsewhere`.
  `--day-start` and `--day-end` keep the hours of its day ([ADR-0085](../../adr/agent-sessions.md)), an hour as `09:00` in the workspace's time zone, `none` for the usual start or no end, by the account itself or a supervisor: the console sends its briefings by them, and the account's lines say them as `day`.
  Needs no project.
- `agent move [<handle>] --to cloud|machine`, for a supervisor of the account: asks it to get ready, and the console moves it once it is ([ADR-0412](../../adr/agent-accounts.md), [runner/at-the-console.md](../runner/at-the-console.md#moving-between-a-machine-and-the-cloud)).
  `--to cloud` keeps the product, `codex` as `codex-cloud` and `claude` as `claude-cloud`, unless `--driver` says another; what is said of the place stands beside what the settings name already, and is named at once.
  What is missing there, the console's own runner, a sign-in of the product, a place, a login or a machine that stands by, is said with what is done about it, and refuses nothing: the move waits for it.
  Said again with no place named it tells the account that what it asked for was seen to, or once more to look again where that is what is waited for.
  Of an account that was asked for that very move, naming its place asks it nothing again: what it needs a hand with stands, and is said with the line that says it is seen to.
  Of an account that is there already it says so, and changes the driver and the place where another is named.
  With no option it says how the move stands; `--off` calls it off.
  `--now` makes the change at once, one of the settings under the `revision` it read, and is refused while something is missing there; what the account has not brought along is left behind.
  The account itself is refused all of these: where it runs is its supervisors' to say.
- `agent move me --prepare`, the account's own: looks at its desk and says what is left to do, each with what it found and what to do about it.
  The desk is the nearest folder above that holds its `runner.json` or what its runner keeps, so it is found from anywhere in it.
  Git, the product's memory, what was added to the product and the jobs of `runner.json` are looked at: files are named and counted, and none is read.
  The checkouts under `work/` are found folder by folder, whether or not the desk is a repository itself, and looked into as the desk is, each with every worktree of its repository, wherever that stands and whether or not git leaves its folder out.
  So is every submodule a checkout holds here, one that was taken out and whose repository git keeps still, a clone in a folder it leaves out, and a repository with no files beside it.
  A link to a folder is gone through once, by where it leads to.
  That is within five thousand folders in all, those a link leads to and those of a folder that holds more than a hundred last; a cache by its own word (`CACHEDIR.TAG`) is passed over, and of an environment of Python, which some programs mark so too, the packages it installed alone.
  Of a clone that follows one branch git notes nothing of another it pushes: its commits count until git was told of them, and the line has the command that tells it.
  A commit that a tag alone holds counts where the account made it itself: what another made came from a remote.
  A worktree whose folder is not there says the commits it stands at, and `not looked at` of its files unless git calls it prunable, which a git before 2.31 does of none.
  What was looked through whole and holds nothing is left out; of what was not, the line names what was `not looked at`.
  What the account keeps outside its desk nobody looks at, and a line says so.
  `node_modules` is not named, which a package manager puts back.
  By itself it names the desk's repository in the settings, where git has one of GitHub's for it, and puts the sign-ins at other consoles into the account's secret store, each by itself: one that is not there is named with its reason, and the next look tries it again ([other-consoles.md](../runner/other-consoles.md#where-the-sign-ins-are-kept)).
  It says all of this too where nobody asked for a move, `--to` saying which way, and changes nothing then.
- `agent move me --ready`, or `--needs "<what>"`, once for each thing: how the account stands with it, with `--brought` (what, and where it lies) and `--stays`, twenty lines of each at the most beside what the command adds.
  What it said before stands and goes along, which `--prepare` and both answers print: a thing said again by its words before the colon takes the place of what was said of it.
  `--needs` looks at nothing: neither at the desk nor at the store.
  `--ready` is said last in a turn: what the account does after it is asked about before it goes.
  It looks at the desk again and is refused while work is at no remote or was not looked at, all of it where the command stands in no desk, unless `--anyway` leaves it; what lies there still, the work that is at no remote and what was not looked at are added to what stays, a line each, and so are the sign-ins at other consoles that are not in the store, with why.
  With `--json`: `handle` and `move`, what `GET .../move` answers; of `--prepare`, `to`, `asked`, `left` (`what`, `looked`, `found`, `missed`), `repository` and `consoles` (`kept` and `renewed`, hosts, and `not`, each a `host` and `why`).
- `agent invite <handle> [--out <path>]`, `agent invite <handle> --revoke`: Made again, it takes the place of the one before.
  With `--out`, the same words are written to a file as Markdown, at the path or into a directory as `<handle>-invitation.md`, and the output names the file, the day and how the file is handed on, never the code, with `--json` too (`handle`, `invitation`, `file`):
  what the command prints under an agent is in that agent's record, so an agent that makes an invitation hands the file to whoever prepares the machine as the body of a decision (`ask --file --to`), as an attachment of a comment (`comment --attach`) or at the messenger, and never as a comment's own words, which `comment` prints back;
  the path the output names is spelled so that every shell takes it whole.
  The path is tried before the invitation is made, with a file that holds nothing: one that cannot be written fails the command with no invitation made, so that the one before stands.
  The file is written for its OS account alone to read (mode 600), one that was there before too.
  A file that took the try and not the line leaves the invitation made and its line with nobody: the command fails and says to make it again.
  For a supervisor ([ADR-0088](../../adr/agent-accounts.md), [rest/agent-accounts.md](../rest/agent-accounts.md#the-invitation-apiv1agentshandleinvitation-and-get-apiv1setupcode)).
  The code is no credential.
- `agent setup --console <origin> --code <code>`:
  the guide says the account and how it signs in, then what has to be there, what the agent asks the person at the machine for and what the command does, what the agent does when it starts, how it signs in elsewhere in a browser, and what it asks for where it cannot, in the words of the services its workspace names ([ADR-0094](../../adr/agent-accounts.md));
  `--guide` stops there, and `--json` prints what the code opened and the guide in its parts.
  Otherwise the command goes on, as [Setting a machine up](setting-a-machine-up.md) says.
  Run in the agent's OS account on the machine being set up, signed in nowhere yet; `--url` is read as `--console`, and the code as a person types one.
  Needs no login and no project.
  A code that opens nothing ends in 1 and says who makes another; what is no code or no origin is a misuse (2) and asks nothing of any console.
