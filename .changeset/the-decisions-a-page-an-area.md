---
"@skillcdn/console": patch
---

The decisions behind the console are kept a page an area under `docs/adr/` of the repository, in place of a file a decision: an entry says what holds today, why, and what was turned down, under the number the code and the documents cite it by. A link of this changelog to a record of before leads to the record as it stood in the last commit that held them. The same link in the readme of a version installed before leads nowhere on the main branch any more: `git grep -n "^## .*ADR-NNNN" docs/adr` finds the entry by its number.
