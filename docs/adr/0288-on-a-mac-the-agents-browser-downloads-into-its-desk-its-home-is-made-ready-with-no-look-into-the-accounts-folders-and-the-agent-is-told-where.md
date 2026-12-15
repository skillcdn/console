# ADR-0288: On a Mac the agent's browser downloads into its desk, its home is made ready with no look into the account's folders, and the agent is told where

- Status: Accepted
- Date: 2026-12-15
- Amends [ADR-0283](0283-on-a-mac-the-agents-browser-keeps-its-data-of-an-app-in-a-home-of-its-own-and-downloads-go-to-the-accounts-own-folder.md), point 3, in where the link in the browser's home points and what the relay looks at before it starts the browser.

## Context

ADR-0283 made the link in the browser's home point at the account's own `~/Downloads`, and the relay listed that folder first to see whether it was empty. With 0.7.1 on a Mac, the browser tool answered in no agent account, ones that ran on 0.7.0 among them. The product gave up after thirty seconds.

- **macOS guards an account's downloads, documents and desktop against every process,** root's among them. It opens them only once a person at a screen allows it, or a management profile does. In an account with no screen session a listing of `~/Downloads` waited, by `ls` and by `sudo ls` alike, while a look at the folder itself (`ls -ld`) answered at once.
- **The relay waited there before it started the program,** so the product's first message was never answered.
- **A download into that folder would wait the same way,** and an agent cannot open it from its shell either: it is no place for files an agent is to find.
- **0.7.1's words for ending a Chrome left waiting,** `pkill -f chrome-devtools-mcp/chrome-profile`, named the processes of every account on the machine.

## Decision

1. **What the browser downloads goes to the desk's `work/downloads`.** `Downloads` in the browser's home is a link to `<desk>/work/downloads`, where the desk is the directory the product starts the relay in. That folder is made where it is missing, for its owner alone, beside `work/inbox` under the folder the desk ignores. The browser's home stays where ADR-0283 put it.
2. **Nothing inside the account's own folders is looked at.** The relay looks at the place of the link in the browser's home and nowhere else. It makes, lists and links to no `~/Downloads`.
3. **The link is the relay's own.** A link there that points elsewhere is pointed at this desk's folder in one step: a new link is made beside it and renamed over it. That is the link 0.7.1 made to `~/Downloads`, or one a session of another desk made.
   - **An empty folder in its place** is removed and the link made.
   - **A folder with files in its place** is left with them. Downloads go there, and the relay says so on its standard error.
   - **A file in its place** leaves downloads with nowhere to go, and is said too.
4. **The making ready is held to five seconds** (`BROWSER_HOME_READY_MS`). Where it takes longer, or the system refuses it, the relay says so on its standard error and starts the program all the same. What was not done goes on by itself and is not waited for.
5. **The agent is told where downloads land.** The relay adds one line to the server's instructions in what the program answers to the product's `initialize`, after the program's own: `Files this browser downloads are saved in <path>.` It is added on a Mac alone, with a window and without, where the place is known, so in every session with the browser.
6. **A Chrome left waiting is ended by its own OS account alone:** `pkill -u "$(id -un)" -f chrome-devtools-mcp/chrome-profile`.

## Consequences

- **A Mac account with no screen session has its browser again.** Nothing before it waits for an approval.
- **Downloads are under the desk, where the agent works and finds them.** The desk ignores `work/`, so they are the machine's and never committed. They stay until the agent removes them. What a browser downloaded into `~/Downloads` before stays there.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)):** one line of 43 characters and the desk's path, about 75 characters, in every session with the browser on a Mac, read as the server's instructions. Before, the agent had no way to know where a download went short of a search.
- **Two desks in one OS account** share one link: it follows the session that started last. One browser uses the profile at a time all the same.
- **Only the runner's browser downloads there.** A person's own Chrome, and one a script starts by itself, keep the account's folder.
- **Seen and not seen.** The wait was seen on a Mac with macOS 27, in every agent account of it. The relay as built is held by the package's tests: played files on every system, the real ones on macOS and Linux. It has not yet run on a Mac. Still to be seen there, in an account with no screen session: the browser starting through the relay, a download landing in `work/downloads`, and the line among the server's instructions in Claude Code.
- **Rejected:**
  - **Keeping `~/Downloads` and looking at it without a listing,** where a download waits all the same and the agent cannot open what it downloaded.
  - **Telling the browser by the protocol where to download,** which the program does not do and a later version of it could undo (ADR-0283).
  - **Saying the place in a session's first words or in the desk's `AGENTS.md`,** read by every account on every system, with a browser or none ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)).
  - **Starting the browser without waiting for its home at all,** where Chrome may make a folder of its own in the link's place first.
