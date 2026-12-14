---
"@skillcdn/console": minor
---

The console on SkillCDN 0.7: every `@skillcdn` package is taken at 0.7.0, and this is the console's 0.7.0 (ADR-0034). Nothing the console calls changed shape, and a pack's answers are passed on and printed as before. What differs is what a pack of 0.7 serves:

- A skill whose name, description, heading or path holds a character no reader sees, a soft hyphen, a Hangul filler, the tag characters three regional flags are spelled with, is reported as invalid and no longer served, as one with a zero-width space was.
- A `license` that states terms in words, `In-house use only`, `Per our agreement, no redistribution`, or names a Creative Commons license with `NC` or `ND`, is read as restrictive: such a skill is named with its source and not served in full.
- A pack read from a directory on the console's machine (ADR-0031) is held to the same two rules.

The installed package carries the web framework twice until the console moves to its new major: its own, and the one the `skillcdn` command's library brings.
