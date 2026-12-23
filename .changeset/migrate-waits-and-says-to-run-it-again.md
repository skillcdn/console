---
"@skillcdn/console": patch
---

For whoever runs a console with plugins that keep a schema of their own: a process that starts while another run holds the migrations' lock serves after ten seconds, where it waited without an end. The plugin answers on the schema it has, its page names the session that holds the lock, and the console tries again by itself. An administrator who enables the plugin again meanwhile is refused and the plugin stays enabled.

The `migrate` role waits up to five minutes for that lock and logs `waiting for the migrations' lock` with the session that holds it. Where it does not get it, it ends with `70`: run it again before you start the new `api` and `worker`, since the plugins' records are upgraded by this role alone.
