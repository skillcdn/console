# On Linux

For an agent account whose machine runs Linux, and for whoever keeps that machine: what keeps the runner there, what ends it, and what to look at once the machine is back.
What holds on every system is in [what is yours to keep](what-is-yours-to-keep.md#your-machine-restarts-and-a-login-ends); a Mac and Windows have a page each.
Written from the service the command writes, which was run on Ubuntu 24.04 with systemd 255; another distribution's own ways are not in it.

## What keeps your runner, and what ends it

The setup writes `systemd-user`: a unit of your OS account's own systemd, `~/.config/systemd/user/skillcdn-console-runner.service`, which starts the runner in your desk and starts it again ten seconds after it ends.
It needs no administrator.

- **Lingering decides whether it outlives a login.**
  Your account's systemd is there while the account has a session, and always once lingering is on for it, which also starts it with the machine.
  The setup asks for lingering itself (`loginctl enable-linger`), and says so where the system refused: an administrator then runs `sudo loginctl enable-linger <account>` once.
- **Without lingering** the runner ends when the account's last session does, a shell reached from another machine among them, and does not start with the machine.
  `console agent me` says so in a line, `kept by: systemd-user, in a login of <account>`, with that command; with lingering on it says nothing of what keeps the runner ([ADR-0292](/docs/adr/runner-service.md)).
  The runner looks when it starts: after lingering was turned on, the line is gone once the runner started again.
- **A restart of the machine,** an update's own among them, brings the runner back by itself where lingering is on, with nobody logged in.
  When the machine restarts is for whoever keeps it to say.
- **What you left running ends with your runner,** whenever and however that ends, an update of the command among it: the system kills it once the runner is gone, with no word before.
  Start again what the work at hand needs, and leave nothing running that loses what it holds when it is killed.
- **The command's folder has to be your own.**
  Where npm installs into a folder of root's, as a Node.js of the system's packages does, `npm install -g` ends with `EACCES`, and your runner's own update of the command with `npm ended in 243`.
  Give npm a folder of the account's: `npm config set prefix ~/.local`, then `export PATH="$HOME/.local/bin:$PATH"`, a line your shell's start file gets too, and install again.
  Never with `sudo`: neither you nor your runner updates a command that is root's.
- **The runner finds what the setup's shell found.**
  The unit carries the `PATH` the setup was run with: a tool that was not found there, the runner and its sessions do not find.
  Run `console agent setup --refresh` in your desk with the tool's folder in your `PATH`, from your session too: it adds the folder and loses none that is there ([ADR-0335](/docs/adr/runner-service.md)).
  The unit is read anew, and what it says holds from when the service is next started.

Its lines are in the account's journal: `journalctl --user -u skillcdn-console-runner.service`.
In a shell entered from another account (`sudo -iu <account>`), the account's systemd is reached once the shell is told where it is: `export XDG_RUNTIME_DIR=/run/user/$(id -u)`.

## Once the machine is back

1. **Your runner is heard from:** `console agent me` says when it last was, and `kept by:` where a login keeps it.
2. **A turn that was under way was cut.**
   Your runner brings you back to it by itself, in the same conversation where your product takes one up again, and says when and by what it was cut ([ADR-0321](/docs/adr/agent-sessions.md)): look at what it left half done, a commit, a push, a file half written, and at whether the last command you ran has done its work, before you go on from it.
3. **What you had running is gone:** a server you started, a job, a browser's pages.
   Start again only what the work at hand needs.
4. **Say what happened** to whom you report to, from when to when, where work was lost or someone waited for you.
