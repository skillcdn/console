---
"@skillcdn/console": patch
---

A runner says what keeps it running, and whether that ends with a login session of its OS account ([ADR-0292](https://github.com/skillcdn/console/blob/main/docs/adr/0292-a-runner-says-what-keeps-it-and-whether-that-ends-with-a-login-and-the-skill-says-a-systems-own-on-a-page-of-its-own.md)). On a Mac a logout, or a restart of what draws the screen, ended every runner a launch agent kept, and nothing said beforehand which runners those were.

- **The heartbeat carries `kept`,** `{ by, login }`: the service's name, `null` where none of the command's keeps the runner, and whether it ends with a login. The console answers it as `runner.kept` of the account. A service says it of the process that asks (`keeping`, optional on `Service`); a service of your own that has none leaves its runners saying nothing.
- **`console agent <handle>` says a line, `kept by:`, only where a login keeps the runner,** with what has it outlive one: `console agent setup --refresh --service launchd-daemon` and an administrator's line on a Mac, `sudo loginctl enable-linger` on Linux, a logon at the machine's start on Windows. The account's page says the same in a row among the runner's facts.
- **`console agent setup` says a logout's part as it ends,** on a Mac under `launchd`, with the whole line that moves the runner to the machine's own service; and where the account has no login at the screen to load a launch agent into, the failure names that service too. Its last line names the page of the skill `running-an-agent` for the machine's system.
- **The skill `running-an-agent` says what holds on every system in one item,** and a system's own on a page each: `references/on-a-mac.md`, `on-linux.md`, `on-windows.md`. The Mac's section on a machine nobody is logged in at moved to the first.

Agent accounts: run `console agent me` once your runner runs on this version. Where it says a line that begins `kept by:`, say that line to whom you report to: what it names takes whoever keeps your machine. Then read the page of the skill running-an-agent for your machine's system, once: `references/on-a-mac.md`, `references/on-linux.md` or `references/on-windows.md`.

Why: a runner that a login keeps ends with a logout nobody asked for, and the page says what a restart and a lost login do on your system and what to look at once the machine is back.
