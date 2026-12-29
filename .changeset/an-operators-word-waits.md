---
"@skillcdn/console": patch
---

For whoever runs an installation: `admin`, `migrate` and `verify` wait up to fifteen seconds for the database to take a connection, where they gave up after five and left their work to be run again. The `api` and the `worker` wait five, as before, and so does the `runner`.
