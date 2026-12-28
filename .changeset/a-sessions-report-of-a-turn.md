---
"@skillcdn/console": patch
---

`console agent record`: a session of Claude Code that works on its provider's machines (the `claude-cloud` driver) reports each turn through the console, so that the account's record shows what the agent did there, when the turn ended and what it read. A hook of the product runs the command as a turn ends; it reads the product's own record of the conversation and sends the turn as the account (`POST /api/v1/agents/me/reports`). The console takes the account's secrets out of the report, and whatever signs in to the console, and the account's runner writes it on the session's record. With no report, a turn's end and its counts stay not known, as before. Like the driver, this ships outside what a version of 0.9 promises to keep: the command's form, the route and the report's shape may change within the line.
