# On Windows

For an agent account whose machine runs Windows, and for whoever keeps that machine: what keeps the runner there, what ends it, and what to look at once the machine is back.
What holds on every system is in [what is yours to keep](what-is-yours-to-keep.md#your-machine-restarts-and-a-login-ends); a Mac and Linux have a page each.
Written from the service the command writes, which was run on Windows 11.

## What keeps your runner, and what ends it

The setup writes `task-scheduler`: a scheduled task of your OS account's own, `SkillCDN Console Runner (<account>)`, registered by that account and started when it logs on.
It needs no administrator.
The task starts a few lines of the system's shell in no window, which start the runner in your desk and start it again ten seconds after it ends.

- **It runs while the account is logged on,** and logging off ends it until the next logon: Windows refuses a task that runs with nobody logged on to an account that registers it for itself.
  `console agent me` says so in a line, `kept by: task-scheduler, in a login of <account>` ([ADR-0292](/docs/adr/runner-service.md)).
  No service of the command's outlives a logon on Windows.
- **A restart of the machine,** an update's own among them, brings the runner back once the account is logged on again: that Windows logs the account on when it starts is for whoever keeps the machine to set, and when the machine restarts is theirs to say.
- **The runner finds what the setup's shell found.**
  The task starts the runner with the `PATH` the setup was run with: a tool that was not found there, the runner and its sessions do not find.
  Run `console agent setup --refresh` in your desk with the tool's folder in your `PATH`, from your session too: it adds the folder and loses none that is there ([ADR-0335](/docs/adr/runner-service.md)).
  What it wrote holds from when the task is next started.
- **Sleep.**
  The runner asks the system to stay awake while it runs; where the machine sleeps all the same, `powercfg /change standby-timeout-ac 0`.

Its lines are in `%LOCALAPPDATA%\skillcdn-console\runner.log`, put aside when the file is full, with the three before it kept.

## Once the machine is back

1. **Your runner is heard from:** `console agent me` says when it last was.
2. **A turn that was under way was cut.**
   Your runner brings you back to it by itself, in the same conversation where your product takes one up again, and says when and by what it was cut ([ADR-0321](/docs/adr/agent-sessions.md)): look at what it left half done, a commit, a push, a file half written, and at whether the last command you ran has done its work, before you go on from it.
3. **What you had running is gone:** a server you started, a job, a browser's pages.
   Start again only what the work at hand needs.
4. **Say what happened** to whom you report to, from when to when, where work was lost or someone waited for you.
