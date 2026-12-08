---
"@skillcdn/console": patch
---

Breaking: a plugin's server code runs with fewer ways around its sandbox. `module.registerHooks` and `module.register` are refused, and so is a name any hook or patched resolver turns into a built-in the plugin may not load, such as `net` or `tls`. `process.kill` is refused, and so are `net.Socket.prototype.connect` and `net.Server.prototype.listen`, whatever object reaches them. A plugin reaches the network through `ctx.fetch`, as before.
