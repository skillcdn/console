---
"@skillcdn/console": patch
---

Breaking: give each role that runs plugins, the `api` and the `worker`, about 50 MiB more memory for each plugin enabled before the deployment moves, since each plugin now runs in a host process of its own. The console reads what a plugin's host writes in frames under a bound, so one plugin can no longer speak as another or end the `api` or the worker with a malformed message. A frame holds the longest answer the console hands over whole, a file put on a decision or an outbound answer; an answer to a call on `ctx` that no frame holds fails its call with `plugin.too_many`, and the host stays up. An outbound answer is held to its 10 MiB with the marks that stand for what was sealed or withheld in it: one they would make longer is refused as `plugin.too_many` before any of it is built, and what the request sealed stays sealed.

For a plugin's author: a plugin's calls on `ctx` run four at once, the rest waiting their turn within their call's time; past a thousand waiting, or 64 MiB of their arguments, the next is refused with `plugin.too_many`, and the plugins of a process together use at most half of `DATABASE_POOL_MAX`. Code that awaits each call never notices. A call on `ctx` carries 32 arguments at most, and a line a plugin logs is cut to 2,000 characters, its fields left out past 16 KiB.
