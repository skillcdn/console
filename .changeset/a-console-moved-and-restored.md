---
"@skillcdn/console": patch
---

The skills say how a console is moved to a newer release and how its backup is restored.
`trying-a-console` moves a trial that is kept with `deploy/install.sh --update`, which names the release that answers; `deploying-a-console` reads the version back after a deployment, and has the order in which the database is restored from its backups, into a new instance and never over the one that is there.
Both stay on the line of versions a console is on, 0.9 say, and cross to a newer line on a person's word alone.

For whoever runs an installation, `deploy/upgrading.md` of the repository says what an installation holds, the backup that comes before a move, the way to a newer release and the way back, and how a backup is restored.
`deploy/install.sh --update` moves an installation to the newest release of its line and says in its last line where a newer line is out, which `--release <version>` crosses once what the changelog marks `Breaking:` was read; where several are out it names the next one, since lines are crossed one by one.
An installation of 0.8.3 is moved by the script of 0.9.0 put beside its own, so that changes committed on the host and the name of its volumes are found there too.
No run moves an installation back unasked; a move stops, with nothing changed, over changes made on the host, over commits made there, which it names with the commands that carry them over, and before a release older than 0.9.0 is started.
Where the console does not start, the script says that it is stopped, that nothing kept was removed, and the two ways on, the way back with the image that ran before by its name; on a first installation it says that there is nothing to go back to.
From 0.9.0 a release is published only from a commit whose checks passed, and every change has first moved an installation of the release before, with work in it, to the image it builds, where every row the database held must still be there with its values, and the release before must still write, change and delete there as it did.
From 0.9.0 an installation runs any release of the line it is on, and any release of the line before, on the database as it is: within a line a migration only adds, and the first release of a line takes away only what no release of the line before uses.
A backup is restored with `deploy/restore.sh <the folder of the backup>`: beside the board that is live, which it puts aside under a name with the moment and never removes, `--undo` putting it back and never going on to an earlier restore; stopped at any moment, it leaves one of the two boards live and is run again.
The backup the guide takes is written under `umask 077`, and its three files are ignored by git and left out of an image built in the checkout.
