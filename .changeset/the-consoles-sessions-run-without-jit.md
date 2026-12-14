---
"@skillcdn/console": patch
---

The console's sessions with its database run without JIT compilation. How many notifications a member has not read is counted with every answer of who is signed in, and for a member with a long record the server compiled that query for a second and more before running it in milliseconds; the count under the notifications page did the same. Every session of the console's own pool and of a plugin's role now asks for `jit = off` as it begins, by the startup parameter `options`, at no round trip. An `options` parameter of `DATABASE_URL` is sent in its place, and a pooler between the console and its database must pass `options` on.
