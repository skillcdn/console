---
"@skillcdn/console": patch
---

The sessions page lists past sign-ins. A session that ended is kept for the deployment's `SESSION_HISTORY_DAYS` (a new setting, default `90`; `0` keeps none) and shown to its member under the living sessions: what it was, through which provider it signed in and from where, where it was last seen, and when and how it ended, signed out there, ended from another session, ended by a supervisor of an agent account, or left unused. The hash of a session's token is removed the moment it ends. `GET /api/v1/sessions` gains `past` and `historyDays`, and `signedInWith` on every session; `SessionList` takes `past` and `historyDays`, and a living row says through what it signed in. An operator who keeps a privacy notice says there that an ended session's addresses, places and browser are kept this long, or sets `SESSION_HISTORY_DAYS=0` (ADR-0256).
