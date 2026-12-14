---
"@skillcdn/console": patch
---

Breaking: the console takes commands from 0.7.0 on, and the command consoles from 0.7.0 on (ADR-0038, ADR-0043): a command and a console go together within one line, and both floors begin the 0.7 line at its first version. A console from 0.7.0 answers a command of the line before with `426` and `client.outdated`, naming the version to install (`npm install -g @skillcdn/console@latest`), and a command from 0.7.0 is refused by a console of the 0.6 line as too new. Move a deployment and the commands that work with it in one sitting: the console first, each machine's command after it; an agent account's runner updates itself once its console answers the new version. Where one machine's command serves several consoles, they move together, and a console still on the line before is reached meanwhile with that line's command (`npm exec --package=@skillcdn/console@<its version> -- console ...`).

A plugin whose manifest names the consoles it runs on within the 0.6 line (`"console": ">=0.6.6 <0.7.0"`) is refused by a 0.7.0 console until its range is raised: publish the plugin for the 0.7 line before the deployment that installs it moves.

The event `workspace.directory_changed`, which tells the board how the reading of who is in stands, is a kind a command before 0.7.0 does not read; the floor covers it. The REST snapshot is taken again at the floors.
