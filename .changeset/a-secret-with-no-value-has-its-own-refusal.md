---
"@skillcdn/console": patch
---

Breaking: a plugin's call that uses a secret with no value to use is refused with `plugin.secret_unset` (409), and no longer with `plugin.forbidden`.
It is answered alike for a secret never set, one forgotten, one past its expiry and one sealed under a key this deployment no longer has, which `ctx.secrets.has` still answers as set; by `ctx.fetch` and by `ctx.secrets.sign`, with the setting's name as `data.secret`.
A name that is no secret setting of the manifest is `plugin.invalid_args`, by `sign` as by `fetch`.
A plugin that told the case apart by the words of the message reads the code instead, and names this version as the least in its manifest's `console`: a console of before still refuses with `plugin.forbidden`.
