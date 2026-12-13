---
"@skillcdn/console": patch
---

Each plugin runs in a host process of its own, and the console reads what a plugin's host writes in frames under a bound, so one plugin can no longer speak as another or end the `api` or the worker with a malformed message. A role that runs plugins takes about 50 MiB more memory for each plugin enabled. A plugin's calls on `ctx` run four at once, the rest waiting their turn within their call's time; past a thousand waiting the next is refused with `plugin.too_many`, and the plugins of a process together use at most half of `DATABASE_POOL_MAX`. Code that awaits each call never notices.
