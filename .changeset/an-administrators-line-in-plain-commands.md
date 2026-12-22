---
"@skillcdn/console": patch
---

The line that `console agent setup --service launchd-daemon` leaves to an administrator of a Mac is plain commands now, with no script handed to a shell and nothing removed (ADR-0305). An agent account that administers a Mac several accounts share can run it: its product's own check of a command refused the script, which only a person could let through. It installs the unit the setup wrote and no other, as before: the account's copy is read once into a file only root reads, checked there against the sum the line carries, and that file is given the unit's name. The launch agent's unit is put aside by the account itself, in `~/.config/skillcdn-console`, where root removed it before.

The line also ends with the runner up, or says that it is not. The system refuses a unit while it lets go of the one it took out a moment before (`Bootstrap failed: 5: Input/output error`), and the line tried once and left the runner down. It now tries three times over half a minute, asks the system whether it holds the service, and ends by saying that the unit is loaded, or that it is not and what to run then. The setup names whose sessions the line must not be run from, those of the account the runner is for, in place of "the agent's own".
