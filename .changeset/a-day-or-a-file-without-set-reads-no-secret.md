---
"@skillcdn/console": patch
---

Breaking: `console secret <name>` reads no value for a word that goes with `--set`. `--expires <day>` or `--file <path>` with `--set` left out fell through to the reading of the secret: the command printed the value and exited 0, so an agent account that meant to put a day on a secret it keeps already had the value among what its session read. Both are now a mistake, answered with a sentence before the console is asked for anything (exit 2): `--expires and --file go with --set`, and a secret kept already is given its day by being set anew, `console secret <name> --set --expires <day>`.
