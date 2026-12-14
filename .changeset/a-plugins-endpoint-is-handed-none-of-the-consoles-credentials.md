---
"@skillcdn/console": patch
---

Breaking: a plugin's endpoint is handed none of the console's credentials, whatever its definition names among its headers: not the cookie, not `proxy-authorization`, and not an `authorization` that holds a token of the console's or a command's session. An endpoint that named `cookie` or `authorization` was handed the caller's console session or token, which a plugin could keep and use as the person. A plugin whose endpoint read them knows who calls from `ctx.caller`, as before; a service's own authorization still reaches a webhook that names it.
