---
"@skillcdn/console": patch
---

Breaking: `console file`, and `console plugin <key> <query>` where a query answers a file, save the file under the last segment of its name, in the working directory or the folder `--out` names. Nothing in the name can lead elsewhere: not `..`, a drive, a stream, a control character or a device name of Windows. A name with nothing left of it is saved as `file`, or as `answer` for a query. A file saved under its own name no longer takes the place of one that is there, such as your `CLAUDE.md`: it is saved beside it as `CLAUDE-2.md`, and the command says where. A path you name in full with `--out` is still written over.
