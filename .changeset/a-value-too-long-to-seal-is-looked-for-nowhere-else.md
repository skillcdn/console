---
"@skillcdn/console": patch
---

Breaking: a plugin that names a value to `seal` which may be longer than a secret may be, 4,096 characters, and whose service may send that value back in another place of the same answer, names that place in `withhold` too. Such a value is still replaced where it stood, its outcome `too_long` as before, and is no longer looked for in the rest of the answer ([ADR-0269](https://github.com/skillcdn/console/blob/main/docs/adr/0269-a-value-longer-than-a-secret-may-be-is-replaced-where-it-stood-and-looked-for-nowhere-else.md)): looking for it in every form it may come back in held the process for seconds, with many times the answer in memory, for one value. A value within the bound is looked for as before.
