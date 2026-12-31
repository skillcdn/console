---
"@skillcdn/console": patch
---

A heartbeat whose `sources[].since`, `until` or `signIn.endsAt` is from before 1970 is refused, and the runner sends none such: a product that knows no end of its sign-in may write one from the year 1, which was kept as an end that had passed.
