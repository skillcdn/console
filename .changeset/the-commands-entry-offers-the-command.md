---
"@skillcdn/console": patch
---

**Breaking:** `@skillcdn/console/cli` exports the command alone: `runCli`, `EXIT` and the type `CliIo`. The helpers its module exported for its own tests (`savedName`, `keepRunning`, `ownWakeMoment` and `COMMAND_WORDS`) are no longer reached from it.
