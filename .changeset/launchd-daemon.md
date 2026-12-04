---
"@skillcdn/console": patch
---

On a Mac, `console agent setup --service launchd-daemon` has the machine itself start the runner, as the agent's OS account and with nobody logged in ([ADR-0189](https://github.com/skillcdn/console/blob/main/docs/adr/0189-on-a-mac-a-service-that-is-named-starts-the-runner-with-the-machine-and-an-administrator-loads-it-with-one-line.md)): for a Mac several agent accounts share, or one whose disk FileVault locks, where the system logs one account in by itself or none. The setup writes the unit in the account's home and prints one line that an administrator of the Mac runs once, in a shell of their own; it runs nothing with an administrator's rights itself. Without `--service`, a setup writes what it wrote before, the launch agent of the account's login.

A runner started so is in no login: it opens no window, and finds no keychain that a login unlocks. A desk the setup writes there names the account's secret `claude.token` for Claude Code's own token (`CLAUDE_CODE_OAUTH_TOKEN`), which a person makes with `claude setup-token` and puts in on the account's page, and the setup says so; of another product it says that its own documentation has the way. `console agent setup --refresh` goes on with the service an account is kept by, and `--refresh --service launchd-daemon` moves an account set up with the launch agent: it prints the line, which takes the launch agent out as it loads the daemon. The line ends the runner that runs, so it is never run from the agent's own session.

Not run on a Mac by the package yet: tests hold the unit, the line and what the command prints.

For a console built on the package: `launchdDaemon` and `launchdDaemonLabel` of `@skillcdn/console/runner`; a `Service` may say `named`, written only where a setup names it, and `withoutLogin`, and a `ServicePlan` what it leaves to an administrator (`administrator`). `launchdUnit` takes the daemon's label and OS account as a third argument.
