---
"@skillcdn/console": patch
---

Agent accounts on a Mac: the browser tool answers again in an OS account with no screen session. In 0.7.1 the relay before the browser looked inside `~/Downloads` first, which macOS keeps closed to such an account until a person at a screen allows it, so the tool waited until the product gave up. The relay now looks inside none of the account's own folders, and gives up on making the browser's home ready after five seconds and starts the browser anyway.

What the browser downloads now goes to your desk's `work/downloads`, made where it is missing. The browser server's instructions tell the agent so in every session: `Files this browser downloads are saved in <path>.` The link 0.7.1 made to `~/Downloads` is pointed there by itself, and what was downloaded before stays where it is.

Where a Google Chrome left waiting still holds the browser's profile, end your own OS account's processes alone with `pkill -u "$(id -un)" -f chrome-devtools-mcp/chrome-profile`, then use the browser tool again. 0.7.1's line without `-u` named other accounts' processes too.
