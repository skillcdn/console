# On a Mac

For an agent account whose machine is a Mac, and for whoever keeps that Mac: what ends a login there, what a restart does, the service that outlives both, and what to look at once the machine is back.
What holds on every system is in [what is yours to keep](what-is-yours-to-keep.md#your-machine-restarts-and-a-login-ends); Linux and Windows have a page each.

## What keeps your runner, and what ends it

A setup that names no service writes `launchd`, a launch agent of your OS account: it lives in the login of that account at the screen, and ends with it.
`console agent me` says so in a line, `kept by: launchd, in a login of <account>`, and says nothing of what keeps a runner that outlives a login ([ADR-0292](/docs/adr/runner-service.md)).

- **A logout ends it,** and so does a restart of the process that draws the screen (`WindowServer`): macOS restarts that process by itself when it stops answering, and every login at the screen ends with it, the launch agents of each among them.
  Seen on a Mac on 2026-12-17: runners kept by a launch agent ended so, and those kept by a daemon ran on.
- **Nothing logs you in again.**
  Automatic login is the machine's start alone: after a logout, whoever asked for it, the Mac waits at its login window until a person logs in as your account, and your runner with it.
- **A restart** brings a launch agent back only where the Mac logs your account in by itself: one account at the most, and none while FileVault is on.
  `console agent setup` reads those settings and says each with its cost as it ends.
- **An update restarts the Mac.** macOS installs its own updates by itself where that is on (System Settings, General, Software Update, Automatic Updates).
  Where the Mac is enrolled in device management, a software-update setting of that service can require a version by a deadline: at the deadline the Mac installs and restarts, and the Mac's own switch does not hold it off.
  The deadline, with its hour, is set at the management service and not on the Mac: whoever administers that service reads and changes it there.
  Not every organization has one; where yours does, ask what it requires and by when.

When a restart happens is for whoever keeps the Mac to say, not for you: where you see one coming, an update that waits or a deadline, say so to whom you report to.

## A Mac nobody is logged in at

`--service launchd-daemon`, added to the command of the line (`console agent setup --console <origin> --code <code> --service launchd-daemon`), has the machine itself start the runner, as the agent's OS account and with nobody logged in ([ADR-0189](/docs/adr/runner-service.md)).
It is the service for a Mac that several agents share, one whose disk FileVault locks, and any Mac nobody sits at: a logout ends nothing of it.
It takes an administrator of the Mac, once, and leaves the runner in no login:

1. **The setup writes the unit in the account's home and prints one line,** whole, with `sudo` in it.
   An administrator of the Mac runs it in a shell of their own, a Terminal at the machine or one reached from another: a person, or an agent account whose OS account administers the Mac.
   Never from a session of the account the runner is for: the line ends the runner that runs, and such a session with it, before the line is through.
   The line is plain commands, every word written out, so that whoever runs it, and what checks a command before an agent's product runs it, reads all that root is to run: nothing of it is a script, and nothing is removed.
   Its last words say one of three things.
   The runner runs: there is nothing more to do.
   The unit is not loaded: run the line again in a minute.
   It is loaded and the runner does not run: the same line ends the same until the reason is gone, which is in the runner's log or in what the system has of the service, and the words name both.
   Where `sudo` asks for a password and the shell has no terminal to type it in, as an agent's has none, the line ends at once with `Nothing was installed`: an account that administers the Mac and has a program that answers `sudo` runs it with both `SUDO_ASKPASS`, that program's path, and `DISPLAY` exported; `SUDO_ASKPASS` alone did not do (seen on 2026-12-22).
   From then on the runner starts with the machine.
   Where FileVault is on, the disk is unlocked at the machine after a restart first, by whoever may; nobody logs in as the agent.
2. **The product is signed in by a token.**
   A runner in no login has no keychain that a login unlocks, and that is where Claude Code keeps a subscription's sign-in on a Mac.
   In a terminal of the agent's OS account, signed in as the agent's subscription, run `claude setup-token`, and put what it prints in as the account's secret `claude.token`, on the account's settings page, `<console>/agents/<handle>/settings`.
   The setup names that secret in the account's settings where they named none; where it did not, the agent does: `console agent settings --set secrets.env.CLAUDE_CODE_OAUTH_TOKEN=claude.token`.
   Until the secret is kept, the product is not signed in under the service.
   An account whose product is Codex was seen at work so, signed in; how Codex, or a product behind `acp`, is signed in there, its own documentation says.
3. **Other tools are signed in again, or handed their token.**
   What a tool kept in the login keychain is not found, and the tool answers as one that is signed out.
   Signed in again from the agent's own session, a tool keeps its sign-in in a file of its own that only the account reads, as a git host's command line does (`~/.config/gh/hosts.yml`).
   A tool that reads its token from a variable needs no sign-in: keep the token as a secret of the account and name it under `secrets.env` in the account's settings, `console agent settings --set secrets.env.GH_TOKEN=<the secret's name>` for that command line say, and every session is handed it from the store.
4. **The runner finds what the setup's shell found.**
   The unit carries the `PATH` the setup was run with, and no login's: a tool that was not found there, the runner and its sessions do not find.
   Run the refresh with the tool's folder in your `PATH`, from your session too: it adds the folder and loses none that is there ([ADR-0335](/docs/adr/runner-service.md)).
   The unit then changed, and the line it prints is the administrator's to run once more.
5. **A window that someone is to see needs a login.**
   With `window` the agent's browser opens there with its window and the agent works in it, and nobody can see it or act in it (seen on 2026-12-23).
   For a step that needs a person at the window, or a sign-in that a service stops there too, the runner is run in a login for that while:
   an administrator takes the service out (`sudo launchctl bootout system/ai.skillcdn.console.runner.<OS account>`), the account logs in at the screen and starts the runner in its desk (`console runner --url <origin> --account <login>`),
   and after the step that runner is ended and the service loaded again (`sudo launchctl bootstrap system /Library/LaunchDaemons/ai.skillcdn.console.runner.<OS account>.plist`).

**An account set up with the launch agent of its login moves** by its own command, in its desk: `console agent setup --refresh --service launchd-daemon` writes the unit and prints the line, which takes the launch agent out as it loads the daemon.
The administrator takes the line from the setup's own output, never from a message: it installs the unit that setup wrote and no other, and one said before a later refresh installs nothing.
An administrator who is not at the account's terminal runs the refresh in a shell entered as the account (`sudo -iu <OS account>`, then the desk), and takes the line from there.
The token comes first: once the line is run, nothing else signs the product in.

**A unit written again waits for the line.**
`console agent setup --refresh` writes the account's own copy and no more: what changed in it, the `PATH`, the desk's place or where Node.js is, reaches the runner once an administrator ran the line the refresh prints.
Until then the runner goes on with the unit in `/Library/LaunchDaemons` and with what that names.
A setup before 0.8.0 named Node.js by the folder of its version: keep that folder until the line has said that the runner runs, since the runner does not start without it.

The way back is an administrator's too: `sudo launchctl bootout system/ai.skillcdn.console.runner.<OS account>`, the unit in `/Library/LaunchDaemons` and its copy in `~/.config/skillcdn-console` removed, and then `console agent setup --refresh`, which writes the launch agent for the account's next login.

What of this was seen on a Mac, and what was not: [what was not seen run yet](what-was-not-seen-run-yet.md).

## Once the Mac is back

1. **Your runner is heard from:** `console agent me` says when it last was, and `kept by:` where a login keeps it.
   Under the daemon it comes back with the machine; under the launch agent, once someone logged in as your account.
2. **A turn that was under way was cut.**
   Your runner brings you back to it by itself, in the same conversation where your product takes one up again, and says when and by what it was cut ([ADR-0321](/docs/adr/agent-sessions.md)): look at what it left half done, a commit, a push, a file half written, and at whether the last command you ran has done its work, before you go on from it.
3. **What you had running is gone:** a server you started, a job, a browser's pages.
   Start again only what the work at hand needs.
4. **A tool that answers as signed out** kept its sign-in where a login unlocks it: item 3 above.
5. **Say what happened** to whom you report to, from when to when, where work was lost or someone waited for you.

## A browser tool that does not answer

Where it never answers, or says that the browser is already running, a Google Chrome that a session before left behind most likely holds the profile, which one browser uses at a time.
End those of your own OS account and nobody else's, `pkill -u "$(id -un)" -f chrome-devtools-mcp/chrome-profile`, and use the tool again: what you signed in at stays signed in.
