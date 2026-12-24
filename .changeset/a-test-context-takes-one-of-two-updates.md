---
"@skillcdn/console": patch
---

The context of `createTestContext` takes one of two updates of a record made at once and refuses the other with `plugin.conflict`, as a console does; before, both were written.
A test may now try what a plugin does when two calls change the same record together.
