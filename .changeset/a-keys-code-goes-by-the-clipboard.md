---
"@skillcdn/console": patch
---

Breaking: `console secret <name> --copy` no longer copies a secret kept as an `otpauth://` address, an authenticator key with what its codes are made by: a key goes into no page, and the command says the form that copies its code. That form is new: `console secret <name> --copy --code` puts the key's one-time code of the moment on the clipboard, never the key, for an agent account whose browser is `chrome`, where no relay types one. It reads the key as `fill_secret` does with `code`, waits for the next code where under fifteen seconds of this one are left, and marks and takes the code off the clipboard as it does any copied value ([ADR-0258](https://github.com/skillcdn/console/blob/main/docs/adr/0258-keep-secret-takes-the-day-a-value-ends-on-and-keeps-a-line-for-each-line-shown-the-clipboard-takes-a-keys-code-and-a-secret-stays-at-one-host.md)). A key kept bare, as base32 letters, is copied as before where `--code` is left out.
