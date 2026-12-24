---
"@skillcdn/console": patch
---

Breaking: a plugin's call that uses a secret with no value to use is refused with `plugin.secret_unset` (409), and no longer with `plugin.forbidden`.
It is answered alike for a secret never set, one forgotten and one past its expiry, by `ctx.fetch` and by `ctx.secrets.sign`, with the setting's name as `data.secret`.
A plugin that told the case apart by the words of the message reads the code instead.
