---
"@skillcdn/console": patch
---

A plugin places a secret in the `authorization` header under a scheme of its own naming ([ADR-0328](https://github.com/skillcdn/console/blob/main/docs/adr/plugin-outbound.md)): `ctx.fetch(url, { secret: { name, as: "authorization:Bot" } })` sends `authorization: Bot <the secret>`, for a service that names a scheme other than `Bearer` for a token. `SecretPlacement` takes `authorization:<Scheme>` beside what it took.

The scheme is written as the plugin spells it: a letter, then letters, digits or `-`, 32 characters at the most. One spelled otherwise is `plugin.invalid_args` before the request goes out, and so is `Basic`, since `basic` is the placement that encodes the pair. The header takes the place of an `authorization` the plugin set itself, as `bearer` does, and the value is taken out of the answer as a bearer's is; the hosts a setting names and its expiry hold as before.

A console of before this version refuses the placement, with nothing sent: a plugin that uses it names this version as the least in its manifest's `console`.
