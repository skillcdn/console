---
"@skillcdn/console": patch
---

`console agent setup` says that the sign-in page is opened in the machine's browser only where a browser can open there. On a Mac the account must have a session at the machine's screen, which it has where it owns `/dev/console`: inside a daemon, or in a shell of an account nobody is logged in as, `open` ends with 0 and opens nothing, and setup then told a person to wait for a page that never came. There the command now runs nothing and says to open the address, with the line for a machine without a screen. Linux and Windows are as they were.
