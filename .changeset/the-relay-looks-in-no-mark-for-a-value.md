---
"@skillcdn/console": patch
---

The browser relay of `console runner` looks for each value that went through it in what the browser's program answers as the answer came, and never in a mark it wrote for another value: a value that holds a mark's words, such as `secret`, no longer turns an earlier `[secret <name>]` into something else, and the marks of several values no longer grow into one another. What the marks add to a message is counted as they are found, and a message they would make longer than the longest line the relay reads, 64 MiB, is not passed on, as a message that nests too deep was not; a call that waited for it is answered that the browser's answer could not be read. That holds for the list of the program's tools too, which ended the relay's reading of the program where it could not be gone through.
