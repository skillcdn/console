---
"@skillcdn/console": patch
---

The `console` command reads a number below zero after an option that takes a value as that value, as it reads `+3` after `--due`: `console agent turns mira --since -7` works as typed, where it was refused as ambiguous unless written `--since=-7`. Whether the option takes such a number is the command's to say, in its own words (`--limit -5` is `Not a number of turns, 1 to 200: -5`); after an option that takes no value, `-1` is still no option of the command.
