---
"@skillcdn/console": patch
---

An agent account's page and `console agent` no longer say "a version the driver was not tried with" beside its product (ADR-0182). A product updates itself every few days and works on, so the label stood on every account, and there was nothing for whoever read it to do. The version itself is shown as before, and `product.tried` is answered as it was.

It is said where it can be why: where the product failed (`crashed`, `start`) or its session ended as none should, under a version the driver was not tried with, the session's record says so in a line, once in a session, and so does the runner's own output: `The product's version may be why: Claude Code 2.1.340 is a version the driver was not tried with (the newest it was tried with is 2.1.329). A newer console command may know it.` A sign-in that ran out, a model's refusal and a usage limit say why themselves.

The `claude` driver now says what it has no reading for, a line that is no message of the product's stream or one of a type it does not know, by its kind and never by its words (`DriverEvent` gains `unknown`). The runner writes it in its own output once for a kind in a session, and, under a version the driver was not tried with, on the session's record once for a kind. The language packs lose `agents.settings.runner.untried`.
