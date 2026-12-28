# `runner.json`

A page of [the runner's specification](../runner.md).

In the desk, the working directory the runner is started in; written by setup, the agent's from then on; no secret in it.

```json
{
  "driver": "claude",
  "wake": ["console"],
  "conversation": "continuous",
  "secrets": { "env": { "GIT_TOKEN": "git.token" }, "files": { ".netrc": "netrc" } },
  "autosave": true,
  "browser": "headless"
}
```

- `driver`: the product's driver, `claude` when the file names none, `codex` for Codex, `acp` for a product that speaks the Agent Client Protocol, and `codex-cloud` and `claude-cloud` for Codex and Claude Code at work on their providers' machines.
  Those two ship outside what 0.9 promises to keep ([the `codex-cloud` driver](the-codex-cloud-driver.md), [the `claude-cloud` driver](the-claude-cloud-driver.md)).
  `product`, left out of the example: `{ "command": "...", "args": [...] }`, the product's command where it is another than the driver's own, and for `acp`, which has none, the command that speaks the protocol with the words it is started with.
  The runner starts a product without a shell: on Windows that does not start the `.cmd` file a product installed with npm is found as, so `product.command` names the product's own program there, its `.exe`.
  `wake`: the wake sources beside the console's own, `slack` and `discord` ([Wake sources](wake-sources.md)).
- `conversation`: `continuous`, or `daily` or `weekly` to begin a new conversation with that briefing when the session is idle then.
  Whatever it says, the agent begins one itself where its work has a break ([An account's own reset](an-accounts-own-reset.md)).
  Under a driver that begins no conversation from here, `claude-cloud`, neither begins one: the session `cloud.session` names goes on, and the agent is told so.
- `secrets`: which secrets of the account's store the runner hands a session, as environment variables and as files of mode 600 under the desk's ignored `work/`, written at the session's start and removed at its end, or at once where the session does not begin.
  A variable's name is a variable's, a file's path stays under `work/`, and a secret's name is one the store could hold; a file that does not read is used in no part.
  Whatever the file names, the runner reads every value of the store, when a session starts and when the store says one changed, to take them out of what it reports.
- `permissions`, left out of the example: the permission mode the product is started in, in the product's own word (`dontAsk` or `bypassPermissions` for `claude`, `workspace-write` or `danger-full-access` for `codex`;
  for `acp`, one of the agent's own modes, or the driver's own `allow` or `deny`, [The `acp` driver](the-acp-driver.md#what-an-agent-over-acp-asks-leave-for)), for whoever prepares the machine to say what the agent does there without asking, as they say whether its OS account may use `sudo`.
  Left out, the product runs in its own default where that is one for a run nobody attends; where it is not, the driver names one: `auto` for `claude`, which starts such a run in its manual mode otherwise, `approve-for-me` for `codex`, which runs it in its read-only sandbox otherwise, and for `acp` the mode the agent has for such a run, where the driver was run against the agent.
- `cloud`, left out of the example: where a product works that works on a machine the runner cannot reach ([A desk away](a-desk-away.md)), for a driver of such a product, as `{ "environment": "...", "session": "...", "repository": "owner/name" }`, each key left out where nothing is to be said.
  `environment` is the id the provider gives the environment the account's work begins in, `session` a conversation there for the account's to begin from, and `repository` the repository the desk is checked out from there, for a driver that is told one.
  The first two are one word each, of letters, digits, dots, hyphens and underscores, 100 characters at the most, and each is handed to the product's command as one word; a key the runner does not know is refused with the file.
  None of them is a secret, and none is a credential of the provider's.
  `session` may also be the address of a session at the product's page, `https://claude.ai/code/<id>`, as a person copies it there, of which a driver hands its command the id alone.
  The `codex-cloud` driver reads `environment` and `session` and takes no `repository`, which the environment names at the provider; the `claude-cloud` driver reads `session` alone, which it needs, since it makes none; a driver whose product works in the desk reads none of them.
  Under the `codex-cloud` driver the runner goes on with the `session` named while it keeps no conversation of its own: a reset, a supervisor's or the account's own, or a new day or week under `conversation`, begins a new thread in the same environment, and the runner goes on with that one.
  A new day or week leaves the `session` named only where a conversation was kept or had been let go: the first signal of an account may be the day's, and goes to it.
  Where the runner goes on with another conversation than the one named, the record says so once for as long as the runner runs (`session_not_used`), with the one in use and since when; the one named is taken up only where the runner keeps no conversation and let none go, as at a first start, and a reset does not go to it.
  An `environment` left out leaves the choice to the product, and in the one real turn that was run so the agent could write no file: a desk whose agent is to work under that driver names one.
- `autosave`: at the end of every session the runner commits and pushes the desk ([ADR-0088](../../adr/agent-accounts.md)), a net under the agent's own commits:
  where the desk is a repository, everything it does not ignore is staged, and nothing under `work/` whatever the desk ignores, committed where anything changed, as `Autosave at the end of a session`, and pushed.
  The push is handed the token the account's store keeps as `git.token`, where it keeps one and the workspace names a git host: answered by a credential helper in the environment of that one command, to that host alone, on no command line and in no file, as the clone of the desk was.
  Git asks nobody at a terminal, what it prints is not kept, and a step that does not succeed is said in the runner's line by how git ended; the runner goes on.
  The push holds nothing up: the runner hears, beats and begins the next session while it goes on.
  One push at a time, and one more after it where the desk was saved meanwhile.
  It has thirty minutes, for a large desk on a slow line, and the runner's end waits five seconds for it.
  A push that is not through by then is ended with whatever it started, and the runner's line says that the desk was not pushed: what is committed goes with the next autosave, which pushes whether or not anything changed since.
  The steps in the desk itself, staging and committing, have no such time: one cut short can leave the repository locked.
  `false` turns it off.
- `browser`: the agent's browser, for a driver that starts its product with one ([ADR-0140](../../adr/agent-accounts.md), [ADR-0151](../../adr/agent-browser.md)).
  A name of a short list, and never words for a product's command line; `headless` where the file names none, in a desk written before there was such a name too.
  Which of them an agent uses is its own to choose, as the file is its own.
  Setup writes it into a new desk whose product is started with one: `headless` where it found the browser and the program that drives it, or the one whoever ran it named; a desk for a product the setup looks for nothing of, behind `acp`, is written without it, and so means `headless`.
  One asked for a kind its product is started with none of, `--browser chrome` under `codex`, is written with `none`, and the setup says so: a desk that said nothing would mean the browser with no window, which nobody looked for.
  - `"headless"`: a Google Chrome with no window, which needs no screen, no extension and no sign-in of its own.
    The driver has the product start a server of the Model Context Protocol called `chrome-devtools`, for that run alone:
    the command's relay ([The relay before the browser](the-relay-before-the-browser.md)), which starts the program that drives the browser, `chrome-devtools-mcp`, and passes on what the two say, with `--headless`, `--no-usage-statistics`, `--no-performance-crux` and `--redact-network-headers`:
    no window, nothing sent of the agent's work to the program's maker, and the headers a sign-in is carried in left out of what its tools answer of a request, since that is in the session's record.
    Its environment says to look at no registry for a newer version of itself (`CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS`).
    The program is installed on the machine (`npm install -g chrome-devtools-mcp@latest`, with the tag:
    asked for by its name alone, npm on a Node.js older than the program needs installs 0.2.6 without a word, the last version that named no Node.js, which answers, knows none of these words and looks for Chrome in one folder), neither carried by the package nor fetched when a session starts,
    and started by its name, through `cmd /c` on Windows, where npm installs a program as a script, with the interpreter told to look where programs are installed and never first in the directory it is started in, the desk (`NoDefaultCurrentDirectoryInExePath`).
    It runs on Node.js 20.19, 22.12 or later, and under an older one ends before it reads a word.
    It finds Google Chrome where the system keeps it (`/Applications` on macOS, the folders of programs on Windows, `/opt/google/chrome` on Linux) and keeps a profile of its own in the OS account's home (`.cache/chrome-devtools-mcp/chrome-profile`), the same one every time, so that a sign-in stays from one session to the next; one browser uses that profile at a time.
    On macOS the program is also given a home of the browser's own, `.cache/chrome-devtools-mcp/home` under the OS account's, by its whole path (`CFFIXED_USER_HOME`, read by the system's own libraries and not by the program, whose profile stays where it is with what was signed in at in it),
    with a window and without ([ADR-0283](../../adr/agent-browser.md)):
    Chrome makes a folder for the data the system has an app keep in the home whatever profile it is given, and macOS 27 opens that place to another maker's app only once a person at a screen allows it, so that in an account with no screen session Chrome waited, without a word, for an approval nobody could give.
    Nothing else of the session is given that home, since every other tool would then look for its own files and keychain there.
    The relay makes it ready before it starts the program, within five seconds: the folder, for its owner alone, and in it `Downloads`, a link to the desk's `work/downloads`, made first for its owner alone where it is missing ([ADR-0288](../../adr/agent-browser.md)).
    Nothing inside the account's own folders is looked at: macOS guards `~/Downloads` against every process of an account with no screen session, and a look inside it waits for an approval nobody can give.
    A link there that points elsewhere, the one 0.7.1 made to `~/Downloads` among them, is pointed at the desk's folder in one step; the link takes the place of an empty folder; a folder with files in it is left as it is, and downloads go there.
    Two desks in one OS account share the one link, which follows the session that started last; a file in the link's place is left as it is, and downloads have no place to go.
    What the relay could not make, or not in time, it says on its standard error, and starts the browser all the same.
    What the product writes meanwhile, its `initialize` first, sent as soon as it starts the relay, is held and passed on once the program is started.
    Where downloads land is said to the agent in one line of the server's instructions, added to what the program answers to the product's `initialize`: `Files this browser downloads are saved in <path>.` Where the program is not on the machine, or does not start, the product says in its first line that the server failed and the session goes on with no tool of it:
    the driver says so on the session's record, with what installs the program, where nothing else would (seen with Claude Code 2.1.322 on Windows, with the program missing and with it on a Node.js it does not run on).
    Run on Windows through the driver, by hand, with Claude Code 2.1.322, the program at 1.14.0 on Node.js 24 and Google Chrome in the 32-bit folder of programs: with no window and with one, a page was opened, its title read and a picture saved.
    A desk that names no browser, on a machine set up before the program was looked for, has none until the program is installed.
  - `"window"`: the same browser, program and profile with its window, started without `--headless` (the relay is started with `--window`): for when someone is to see the agent's browser, or to act in it.
    The agent names it in its own `runner.json` and names `"headless"` again after, and the runner takes each change between two turns; what was signed in at with a window stays signed in without one.
    It opens on the desktop the OS account is logged in at.
    A runner in no login ([the service](the-service.md), `launchd-daemon`) has none, whoever is logged in: Google Chrome started with its window all the same there, and a page was opened and read in it, in a session of such an account (seen on a Mac, 2026-12-23), but nobody can see that window or act in it, and neither the driver nor the relay says so.
    No setup writes it: an agent names it by itself where a sign-in is stopped with no window, asking nobody, and names `"headless"` again after ([ADR-0183](../../adr/agent-conduct.md)),
    which the desk's `AGENTS.md` says in a clause, since it reads otherwise as a change of how the account is set up.
    Seen on a Mac on 2026-11-26: a new sign-in at Google, which a browser with no window was answered with an error page for after its second step, twice, went through with the window, in the same profile, and stayed once the desk named `"headless"` again; and with several OS accounts logged on to one Mac, each account's window came up in its own screen session.
    Not seen on Windows or on Linux.
  - `"chrome"`: the product's own browser tool, in the Chrome of the OS account with its window: the `claude` driver starts the product with `--chrome`, without which a run nobody attends has no such tool.
    The product's extension is installed in that browser and signed in by a person.
    No relay stands before it: a secret goes to a page there by the system's clipboard ([The relay before the browser](the-relay-before-the-browser.md)).
  - `"none"`: no browser, for an agent that is to have none.
    It is said, and never meant by saying nothing; a session then has only what the product gives it by itself.
  - The `claude` driver takes each.
    The `codex` driver takes `headless` and `window`, said with the conversation ([the `codex` driver](the-codex-driver.md#codex-and-the-agents-browser)), and nothing of `chrome`, a tool its product has none of.
    The `acp` driver takes the same two, named with the session ([the `acp` driver](the-acp-driver.md#an-agent-over-acp-and-the-browser)).
- Where the agent listens at a messenger is no key of the file ([ADR-0190](../../adr/messenger.md), [Wake sources](wake-sources.md)): it is the account's own to say, with `console agent listen`, and kept with the account at the console.
  `channels`, which a desk written before 0.6.5 may hold, the ids of the channels the agent listened to (`["C0123ABCD"]`, fifty at most, never a name), still reads, so that such a file is not refused, and says nothing any more ([ADR-0216](../../adr/messenger.md)):
  no conversation is heard whole, and the runner moves nothing of it to the account's record.
  The agent may take it out of the file.
- `gather`, left out of the example: how often what a wake source gathered is handed over ([ADR-0216](../../adr/messenger.md), [Wake sources](wake-sources.md)), `{ "every": 30 }`, in whole minutes, 15 at the least and 1440 at the most.
  Left out, sixty.
  With `outsiders`, the desk says what people outside the console may cost ([ADR-0354](../../adr/messenger.md), [What people outside the console write](messenger-outsiders.md)): `{ "every": 60, "outsiders": { "every": 15, "hour": 20, "day": 100 } }`, each key optional.
  `every`, the whole minutes between two hand-overs of what they wrote, 15 at the least and 1440 at the most, thirty where left out; `hour`, how many wakes at once one outsider causes within an hour, 0 to 600, twenty where left out; `day`, how many all of them cause within a day, 0 to 10000, a hundred where left out.
  At 0 no outsider wakes the account at once, whatever it says of one: what they write is handed over gathered.
- `status`, left out of the example: how the agent stands to whoever waits for it, shown where a wake source has a place for it ([ADR-0170](../../adr/messenger.md), [Wake sources](wake-sources.md)).
  Left out, as setup writes a desk and as every desk written before has it, it is shown with the source's own emoji and words, and a turn is given thirty seconds before the agent is said to be at work.
  `false` shows nothing at all.
  An object names what the desk wants otherwise, each key left out staying the source's own:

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
  Anything else under `status`, a key the runner does not know among it, is refused with the rest of the file, in words that say which and why (`runner.json: status.thinking.emoji: is an emoji by its name between colons, as :hourglass:`).
- `jobs`, left out of the example: the commands the runner runs by itself at an interval, which cost no turn and wake the agent only where one fails or writes ([Jobs](jobs.md), [ADR-0295](../../adr/runner.md)).
  Left out, as in every desk setup writes, there is none.
- A runner started where there is no `runner.json` runs with these defaults and hands the session no secret.
- **A file that changed is taken by itself** ([ADR-0144](../../adr/runner.md)).
  The runner looks at it with every heartbeat.
  One that reads and is another than the runner was started with, seen so twice a heartbeat apart, has the runner end between two turns, the open session ended as one restarted and a `status` event saying why, and the command begins the next runner with the file as it is, in the same process and with the conversation kept.
  The look goes on until then, and a file put back, or one that stopped reading, ends nothing; where the file stops reading between the runner's end and the next one's beginning, the next begins with the file as it last read.
  One that does not read changes nothing: the runner goes on with what it had, says so once in its own lines, and tells the agent what is wrong with it in a message of its own, under a header that carries the session's mark (`[console <mark> · runner]`), once for each thing that is, in the session that is open or the next one that opens.
