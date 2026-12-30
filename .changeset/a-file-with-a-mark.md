---
"@skillcdn/console": patch
---

The command reads a file, and what is piped to it, by the mark it begins with, and leaves the mark out.
Windows PowerShell 5.1 begins every file it writes with one that no editor shows, U+FEFF: `console doc write notes --file notes.md`, the body of a task, a comment and a decision were refused for a character nobody wrote.
A file it writes with no encoding named is UTF-16, and is read as well.
The same holds for a desk's `runner.json`, `.skillcdn-console.json`, a desk's records and the files of a plugin that `console plugin check` reads.
