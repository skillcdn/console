---
"@skillcdn/console": patch
---

A plugin's job at a time of day runs once on the nights the clock is put forward and back.
Where the clock skipped its hour it ran an hour early and again at each pass until that hour was over; it runs once, just past the hour.
Where the clock said its hour twice and the console came to it late, it could run at both; it runs at one of the two.
