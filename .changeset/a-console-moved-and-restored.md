---
"@skillcdn/console": patch
---

The skills say how a console is moved to a newer release and how its backup is restored.
`trying-a-console` moves a trial that is kept with `deploy/install.sh --update`, whose last line names the release that answers; `deploying-a-console` reads the version back after a deployment, and has the order in which the database is restored from its backups, into a new instance and never over the one that is there.

For whoever runs an installation, `deploy/upgrading.md` of the repository says what an installation holds, the backup that comes before a move, the way to a newer release and the way back, and how a backup is restored.
From 0.9.0 a release is published only from a commit whose checks passed, and every change has first moved an installation of the release before, with work in it, to the image it builds.
From 0.9.0 an installation runs any release of the line it is on, and any release of the line before, on the database as it is: within a line a migration only adds, and the first release of a line takes away only what no release of the line before uses.
The backup the guide takes is written under `umask 077`, and its three files are ignored by git and left out of an image built in the checkout.
