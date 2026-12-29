---
"@skillcdn/console": patch
---

For whoever runs an installation: a console goes on after its database was away, without being started again.
A connection the database's restart, a failover or a gateway had dropped took its place among the process's connections with it, wherever a change was the first thing asked on it. A process could lose them all that way, after which every request waited five seconds and failed, and a process that was stopped waited for them.
Such a connection is replaced now, and the one change fails, as it did.
A question the database does not answer at all fails within seconds, where it was waited for as long as the system took to give the connection up, a quarter of an hour and more.
An upgrade's `migrate` step in front of a database that takes the connection and says nothing ends after fifteen seconds and says so, where it waited without an end.
