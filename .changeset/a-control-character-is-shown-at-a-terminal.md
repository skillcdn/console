---
"@skillcdn/console": patch
---

At a terminal the command shows a control character of what it prints as U+FFFD and obeys none. Much of what `console skill`, `console task` and the other reads print was written by whoever may write a pack, a task or a comment, and a terminal takes an escape in it as a command of its own: it can retitle the window, erase a line, or move back over a line printed to be run. Tabs and line ends stay, standard output and standard error are judged each alone, and through a pipe or into a file the text goes on byte for byte, so nothing changes for an agent or a script. The rule is the `skillcdn` command's (`shownAtTerminal` of `@skillcdn/cli/line`, new in SkillCDN 0.7.0), so the two commands show a pack's text alike.
