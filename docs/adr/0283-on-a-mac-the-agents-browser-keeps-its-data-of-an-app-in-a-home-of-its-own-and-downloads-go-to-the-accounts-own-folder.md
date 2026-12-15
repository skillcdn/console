# ADR-0283: On a Mac the agent's browser keeps its data of an app in a home of its own, and downloads go to the account's own folder

- Status: Accepted; point 3, where the link in the browser's home points and what the relay looks at before it starts the browser, amended by [ADR-0288](0288-on-a-mac-the-agents-browser-downloads-into-its-desk-its-home-is-made-ready-with-no-look-into-the-accounts-folders-and-the-agent-is-told-where.md): downloads go to the desk's `work/downloads`, and nothing inside the account's own folders is looked at
- Date: 2026-12-15
- Amends [ADR-0151](0151-an-agents-browser-is-a-chrome-with-no-window-unless-its-desk-names-the-products-own.md), point 2, in what the program that drives the browser is started with on macOS.

## Context

On a Mac, Google Chrome 159 makes the folder of its data as an app, `~/Library/Application Support/Google/Chrome` and the crash reports in it, whatever profile it is started with. macOS 27 guards the place where another maker's app keeps its data, and opens it only once a person at a screen allows it, or a management profile does.

- **An account with no screen session has nowhere to be asked.** Chrome starts and waits: one process, using no processor, saying nothing, and the agent's browser tool never answers. The system's log says every five seconds that an approval timed out. An account where a person once allowed it at a screen runs, which is why it went unseen until an automatic update of Chrome reached accounts that never had a person at their screen.
- **What did not help:** making the folder beforehand as an administrator, starting Chrome apart from the program, turning its crash reports off, and giving it another `HOME`.
- **What did:** `CFFIXED_USER_HOME`, by which the system's own libraries take another folder for the account's home. Given that, Chrome started at once, kept its data as an app in that folder, and never touched the guarded one. The program was started with the runner's words and that one value, and a page opened; a cookie set in it was there after the browser was started again.
- **What the console asks of a person stays what it was.** It is set up by people who are no administrators of their machines: an approval at a screen, or a management profile, for each agent account is not a step it may add. Chrome keeps updating itself, which is what keeps it safe.

## Decision

1. **On macOS the program that drives the browser is given a home of the browser's own.** `CFFIXED_USER_HOME` is `<home>/.cache/chrome-devtools-mcp/home`, by its whole path, beside the program's own profile, where `<home>` is the OS account's home as the runner reads it. It is given always, with a window and without, and no file names or changes it. It is given to the program alone: the product and every other tool it starts keep the account's home, where `gh`, the keychain and the system's defaults look for their files.
2. **The profile stays where it was.** The program takes its home from the runtime, which reads `HOME`, and not from the system's libraries, so its profile stays `.cache/chrome-devtools-mcp/chrome-profile` under the account's home. It starts Chrome with a keychain of its own and a password store in the profile, never the account's keychain (read in its source, 1.16.0). What an agent signed in at stays signed in.
3. **The relay makes that home ready before it starts the program.** It makes the folder, for its owner alone. In it, `Downloads` is a link to the account's own `~/Downloads`, because Chrome downloads into the folder of downloads of the home the system names, which is now the browser's. Where the account has no such folder, one that was never logged in at a screen, it is made first, for its owner alone, so that the link points at a folder.
   - **What is there already is left as it is.** The link is made where its place is empty, and in the place of an empty folder.
   - **A folder with files is left with them,** and the relay says in a line where downloads go.
   - **A link someone made is left too,** whatever it points at.
   - **Two sessions that start at once** make one link, and the other takes it as it finds it.
   - **What the relay cannot make it says on its standard error,** never on the protocol's output, and it starts the browser all the same.
4. **A runner with no relay gives the same value and makes nothing.** That is a runner built from the package and not started by the command. Its driver names the program with the value where its host says the account's home (`DriverHost.home`). The folder and the link are made by the command's relay alone, which runs on the machine: the runner's host touches files outside the desk for this and for nothing else (`RunnerHost.home`, `RunnerHost.homeFiles`).

## Consequences

- **A Mac account with no screen session has its browser again,** with no step of a person's. An account that ran before runs as it did, with its sign-ins.
- **Chrome's data as an app is kept under the new home:** crash reports and what Chrome keeps beside its profiles. What it kept in the guarded folder before is left there, and the agent's browser no longer uses it.
- **Downloads land in the account's `~/Downloads` as they did.** Where a browser downloaded into the new home before there was a link, which a person trying the value by hand may have done, that folder stays where it is. Downloads go there until someone empties it, and the relay says so at every start.
- **What else the system names under the home follows it.** That is the desktop and documents a save dialog offers, which a browser with no window does not open, and the fonts of the account's own library. A picture or a PDF the program saves is written by the program, at the path it is given, and does not move.
- **A Chrome left waiting from before holds the profile.** Until it is ended, the program says the browser is already running for that profile. It is ended once, by whoever keeps the machine.
- **Only the runner's browser is given it.** A script that starts Chrome by itself, as a skill that renders a page to a PDF may, is given nothing by the runner, and is the script's to fix.
- **Seen and not seen.** The value was seen to work by hand on a Mac with Chrome 159 and macOS 27, through the program, with no window. A download went through a link made by hand to the account's own folder, in one account. The relay as built runs in the package's tests: the folder, the link and the value with played files on every system, and the files themselves on macOS and Linux. It has not yet run on a Mac. Still to be seen on one, in an account with no screen session:
  - the browser starting through the relay;
  - a sign-in staying;
  - a download landing in `~/Downloads` with no approval asked.
- **Rejected:**
  - **Giving the value to the whole session,** which moves the files and the keychain of every other tool.
  - **Another `HOME`,** which did not help, and moves the program's profile with what was signed in at.
  - **A setting in `runner.json` for the environment,** where no account needs another value.
  - **An approval at a screen, or a management profile,** which takes a person, and an administrator, for each account.
  - **Chrome's own setting of where to download, written into the profile,** a file Chrome writes itself while it runs.
  - **Telling the browser by the protocol where to download,** which the program does not do and which a later version of it could undo.
  - **Moving a folder with files out of the link's way,** since its files are someone's.
