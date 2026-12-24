---
"@skillcdn/console": patch
---

A runner that is told to stop is done within twenty seconds, which is the least any of its services gives it, however slow the console is and whatever its wake sources do. Before, a source that did not end when it was told to, over a request that is never answered say, held the runner's end for ever, and so did a console that did not answer the runner's last calls: the process stayed, heard nothing, and the service started no other. The runner now goes without them and names them in its log, and so does one that ends for an update or for another `runner.json`. What a messenger brought just before the end is still handed to the console, which has fifteen seconds to take it; what it did not take by then the next run reads back at the messenger, at Slack only where the account keeps a `slack.user_token`.

An install of a newer command that the runner had begun is let end first, for as long as the service gives the runner: ninety seconds under systemd, where the unit has the line of this release, and twenty under launchd. A runner started anew for its `runner.json` no longer begins the same install a second time beside it.
