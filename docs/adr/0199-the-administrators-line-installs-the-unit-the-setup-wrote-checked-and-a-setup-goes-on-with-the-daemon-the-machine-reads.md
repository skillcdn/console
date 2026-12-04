# ADR-0199: The administrator's line installs the unit the setup wrote, checked, and a setup goes on with the daemon the machine reads

- Status: Accepted
- Date: 2026-12-04
- Amends [ADR-0189](0189-on-a-mac-a-service-that-is-named-starts-the-runner-with-the-machine-and-an-administrator-loads-it-with-one-line.md) in two things: what the line of its point 4 installs and in which order, and by what a setup that names no service knows that an account is kept by the daemon (its point 6).

## Context

Under ADR-0189 the setup writes the daemon's unit as a file in the account's home, and an administrator of the Mac runs one line that copies that file into `/Library/LaunchDaemons` and loads it. A read of the code before the release found two things wrong with that.

**The line installed whatever the file held when it was run.** The file is the account's own, written with the account's rights. Between the moment the setup says the line and the moment an administrator runs it, anything that runs as the account can write another unit there: a session of the agent's that was talked into it, above all, and every refresh that changes the unit says the line again. A unit with no `UserName`, or with another program, is run by the system as root from the next start. A link in the file's place has `install` read a file only root reads and leave it in a folder everyone reads. The decision said of the installed unit that it is "the administrator's and written by nobody else", and the line did not hold that of what it copied.

**Only a refresh looked for the daemon, and only by the account's copy.** A setup run again from an invitation's line, which names no service, wrote and loaded the launch agent of the login beside a daemon that was running: two runners for one account at the next login. A refresh after the copy was taken away did the same in writing.

## Decision

1. **The line installs the unit the setup wrote, and nothing the copy came to hold since.** It carries the SHA-256 of the unit as the setup planned it. A shell of root's reads the account's file once into a file of root's own, checks that file against the sum, and installs that file, never the account's:

   ```
   sudo sh -c '<the script>' sh <the file> <the sum> /Library/LaunchDaemons/<label>.plist && { sudo launchctl bootout gui/<uid>/ai.skillcdn.console.runner 2>/dev/null; sudo rm -f <home>/Library/LaunchAgents/ai.skillcdn.console.runner.plist; sudo launchctl bootout system/<label> 2>/dev/null; sudo launchctl bootstrap system /Library/LaunchDaemons/<label>.plist; }
   ```

   The script is `mktemp`, `cat` of the file into it, `shasum -a 256 -c`, `install -o root -g wheel -m 644` of the checked file, and the removal of the temporary file whatever came of it. It is a fixed text: the file, the sum and the unit are its words, each quoted as a shell takes one whole. A copy that does not check installs nothing, and the line says so and that the setup is run again.

2. **The checked install comes first.** What takes the launch agent out, removes its unit and takes out the daemon loaded before follows only where the install succeeded, so a copy that does not check leaves the machine as it was, with the runner it had.

3. **What the sum protects, and what it does not.** It holds for the line a person read from a setup they ran or watched: the file may change after, the line does not. A line passed on by an agent's session is that session's word, as before; the skill has the person read the line from the setup's own output. The administrator still runs a line they were given, with their rights.

4. **An account is kept by the daemon where the machine reads its unit.** A setup that names no service, a first one and a refresh alike, goes on with a service written only where it is named when the file the system reads (`administrator.unit`) is there, whatever became of the account's copy; it never writes the platform's own service beside it. A refresh goes on with it where the account's copy is there too, as ADR-0189 has it: an account on its way to the daemon, whose line was said and not yet run.

## Consequences

- The line is longer, and is still one whole line. It needs `shasum`, `mktemp` and `install`, which a Mac has.
- A refresh that changed the unit says a line with another sum; a line said before no longer installs, and says to run the setup again.
- A machine that reads a daemon's unit for an OS account is set up again with the daemon, without `--service`. The way back to the launch agent stays an administrator's: the daemon taken out and its file in `/Library/LaunchDaemons` removed, then a refresh.
- Whether the system opens the daemon's log, which is under the account's home, with the account's rights was not seen on a Mac by the package; launchd.plist(5) leaves it unsaid. The unit was never loaded by the package on a Mac (ADR-0189).
- **Rejected:**
  - carrying the unit in the line itself: a line of two thousand characters that nobody reads, where the file can be read and compared;
  - checking the account's file and then installing it: it can change between the check and the copy;
  - having the setup ask for an administrator's rights and install the unit itself: a setup has none, and is run by the account's own command on a refresh.
