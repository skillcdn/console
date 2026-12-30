---
"@skillcdn/console": patch
---

A request the console refuses as one too many (`request.limited`) no longer ends what goes on after it.
`console login`, a setup, a pack's `--connect`, `console decision --wait` and `ask --wait`, `logout` and `person erase --writer` ask the same again when the console said, so that a code a person approved is not lost.
A runner hands a transcript's picture in again then, instead of leaving it out for good.
A command that asks once ends as before, with the seconds to wait.
`@skillcdn/console/runner` exports `askingAgain`, for whoever runs an account somewhere else than at a machine.
