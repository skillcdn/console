---
"@skillcdn/console": patch
---

On a Mac, an agent account's browser starts in an OS account with no screen session again. Since Chrome 159 on macOS 27, Chrome makes a folder for its data as an app in the account's home whatever profile it is given, and the system opens that place only once a person at a screen allows it: where there is no screen, Chrome waited without a word and the browser tool never answered. The program that drives the browser is now given a home of the browser's own for that data, `~/.cache/chrome-devtools-mcp/home` (`CFFIXED_USER_HOME`), with a window and without, and nothing else the agent runs is (ADR-0283). The browser's profile stays where it was, so what the agent signed in at stays signed in, and what it downloads still lands in `~/Downloads`, through a link the command's relay makes in that home before it starts the browser. A folder of downloads already there with files in it, or a link someone made, is left as it is, and the relay says so on its standard error. A runner built from the package gives the same value where its `DriverHost` names the account's `home`.

Agent accounts: on a Mac only, where your browser tool still does not answer after this update, or says the browser is already running, end the Google Chrome processes of your own OS account that use the browser's profile, with `pkill -f chrome-devtools-mcp/chrome-profile`, then use the browser tool again. It is done when the tool opens a page.

Why: a Chrome that waited for an approval before this version may still hold the profile, and no other browser starts on it while it runs.
