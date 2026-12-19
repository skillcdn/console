---
"@skillcdn/console": patch
---

A session's browser is read as SkillCDN reads one (ADR-0290). A console keeps, beside the user agent, the three hints a browser sends unasked (`sec-ch-ua`, `sec-ch-ua-mobile`, `sec-ch-ua-platform`), cut at the edge, and reads a session and a past sign-in with `deviceFactsOf` of `@skillcdn/core` 0.7.1, the hints first: a Chrome run without a window reads as Chrome where it read as no browser, a browser that names itself in its brands alone reads by its own name, and a phone is told from a tablet by the browser's own word. A session begun before this version reads from its user agent alone.

For a console of one's own: `restSessionSchema` and `restPastSessionSchema` gain `platformVersion`, the system's version, and `model`, the device's model, each `null` where the browser stated none and read as optional, since a console of before answers neither. `SessionList` says them in a session's line where they are stated, `Chrome 120 on Android 14 · <model>`, with no new prop. The console needs the migration of this version, which adds three columns to `sessions`.
