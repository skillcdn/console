---
"@skillcdn/console": patch
---

`console help take` and `console help rules` say of `--rules <mark>` what the first line of the rules says since 0.6.3: a take in this session leaves the rules out. They still said "a later take", which was read as the take after the next, so that the rules were printed twice.
