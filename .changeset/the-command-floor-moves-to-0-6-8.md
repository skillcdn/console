---
"@skillcdn/console": patch
---

Breaking: the console takes commands from 0.6.8 on (ADR-0038). The event `workspace.directory_changed`, which tells the board how the reading of who is in stands, is a kind an older command's reader refuses, so a console from 0.6.8 answers a command before 0.6.8 with `426` and `client.outdated`, naming the version to install (`npm install -g @skillcdn/console@latest`); an agent account's runner updates itself. The command's own floor stays at 0.6.0, since it needs nothing new of the console. The REST snapshot is taken again at the floors.
