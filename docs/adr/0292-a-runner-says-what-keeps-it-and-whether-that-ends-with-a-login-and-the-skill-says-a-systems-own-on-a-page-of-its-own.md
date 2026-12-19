# ADR-0292: A runner says what keeps it and whether that ends with a login, and the skill says a system's own on a page of its own

- Status: Accepted
- Date: 2026-12-19
- Adds to [ADR-0189](0189-on-a-mac-a-service-that-is-named-starts-the-runner-with-the-machine-and-an-administrator-loads-it-with-one-line.md), whose services say two things of themselves and now a third, and to [ADR-0140](0140-a-machine-is-given-its-least-and-the-agent-does-the-rest-itself.md), whose setup says what of a machine leaves an agent unheard.

## Context

A machine nobody sits at restarts, and loses its logins, with nobody asking. Seen on a Mac that agent accounts share: the process that draws the screen stopped answering, the system restarted it, and every login at the screen ended. The runners a launch agent kept ended with their logins; those a daemon kept ran on. No account was logged in again until a person came, since a Mac logs one in by itself only as it starts.

- **Nothing said which runner a logout would end.** A setup that names no service writes the launch agent, on a machine nobody sits at too. `console agent <handle>` and the account's page said where a runner ran and never what kept it, and once it was gone they said only that it was not heard from.
- **What is true of a restart everywhere was written nowhere,** and what is true of a Mac alone stood in the skill every agent account reads: an item of 1,063 characters in `SKILL.md`, read on Linux and Windows too.
- **A setup said a restart's part and not a logout's.** Its advice at the end, automatic login, mends nothing of a logout, after which no account is logged in by itself.

## Decision

1. **A service says whether it keeps the process that asks** (`keeping`), beside `named` and `withoutLogin`: by what that process sees of itself, its environment, its parent, its OS account, and whether a file is there, and with nothing run. It answers whether a runner kept so ends with a login session of its OS account: yes, no, or not known.
   - `launchd` and `launchd-daemon` go by the name the system's launcher hands what it starts, the unit's label; a process handed none is the launcher's where it is its own child and the unit is where the launcher reads it. A launch agent ends with its login; a daemon with none.
   - `systemd-user` goes by what systemd hands what it starts, with the unit there, and ends with the account's sessions unless lingering is on for the account.
   - `task-scheduler` goes by the variable its own lines name their process in, and ends with the account's logon.
2. **The runner asks once, as it starts, and says it with every heartbeat:** `kept`, `{ by, login }`, the service's name or `null` for none of the command's, and `true`, `false` or `null`. A service written only where it is named is asked first. Where one service of the platform cannot tell, a console's own say, and none says yes, the runner says nothing.
3. **The console keeps it with where the runner runs,** in the same record and with no migration, as the last heartbeat said: none where that said none. Whoever reads the account's runner reads it, as `runner.kept`. No event and no notification is raised for it, so the oldest command the console takes stays as it is.
4. **It is shown only where a login keeps the runner.** `console agent <handle>` says one line under where the runner runs, and the account's page one row among the runner's facts: what ends the runner, and what has it outlive a login, by the service. For `launchd`, `console agent setup --refresh --service launchd-daemon` in the desk and the line that prints, an administrator's; for `systemd-user`, `sudo loginctl enable-linger`; for `task-scheduler`, that Windows logs the account on as it starts, since no service of the command's outlives a logon there. The words are the command's and the packs', composed from the service's name: nothing a runner sends is shown as a sentence.
5. **A setup says a logout's part as it ends.** On a Mac under `launchd`, first among what leaves the agent unheard: what a logout ends, that nothing logs the account in afterwards, the whole line that moves the runner to the machine's own service, and that service's cost. Where the screen is another account's (`/dev/console`, [the look of a setup's sign-in](../specs/cli.md#setting-a-machine-up)), it says so; and where the launch agent could not be loaded there, the failure names the daemon with the same line. It writes nothing that takes an administrator unless that service is named.
6. **The skill keeps what holds everywhere, and a page says each system's own.** `running-an-agent` has one item for every agent account: a machine restarts and a login ends, the runner has to outlive both, where `console agent me` says that it does not, and what to look at once the machine is back. `references/on-a-mac.md`, `on-linux.md` and `on-windows.md` each say one system's own, for its agent and for whoever keeps the machine; the Mac's section on the machine's own service moves there from the page on preparing a machine.
7. **The page is named once.** A setup's last line names the page of the machine's system. An account set up before reads the name in what its runner hands it after the update ([ADR-0187](0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md)). Nothing is added to what a session reads as it begins.

## Consequences

- **A runner a logout would end is read before the logout comes,** by the account itself and by whoever supervises it, and the line that mends it is beside it.
- **What it costs ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).** The skill's body is 131 characters shorter (31,831 to 31,700), and an account on Linux or Windows no longer reads a Mac's item there; its own page is 3,162 or 2,733 characters, read once, and a Mac's 7,828, of which 3,619 stood on the page on preparing a machine before, where whoever prepared a machine of any system read them. `console agent <handle>` is one line longer, 287 characters for `launchd`, only for a runner a login keeps. A setup ends with one line more, 193 characters, and on a Mac under `launchd` with a second of about 570. A session's first words and the desk's instructions are as they were. A supervisor takes no step to see it.
- **A runner looks once.** After lingering was turned on, or a move to another service, the line is gone when the runner next starts, not before.
- **A runner started by hand says so** (`by: null`), and nothing is shown for it: whoever keeps such a runner by their own means was told nothing they asked for. The word is kept for whoever reads the record.
- **An older runner, and an older console, lose nothing:** the field is optional both ways, and a console of before leaves it out of what it keeps.
- **Not built:** a note of the runner's when it comes back after a time it was ended in. A runner that starts does not know that it was away, unlike one that slept, and saying it with every start would say it after every update too.
- **Seen and not seen.** What a Mac's launcher hands a process, and where lingering is kept, are written from the systems' documentation and held by tests against what a process is played to see. None of the four looks has run on its system yet.
- **Rejected:**
  - **A mark in each service's unit,** which would be exact, and would have every unit written before read as changed: an administrator's line to run again on every Mac under the daemon.
  - **A column of its own,** for two words that belong with where the runner runs.
  - **An alarm when a runner a login kept goes unheard,** which is the `unheard` the console tells already.
  - **Writing the daemon unasked on a Mac with no screen session,** which takes an administrator the setup does not have, and leaves a runner that does not run until one comes.
  - **Saying the system's page in a session's first words,** read by every account in every session ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)).
