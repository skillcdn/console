---
"@skillcdn/console": patch
---

Breaking: an ended session's addresses, places and browser are now kept for 90 days unless set otherwise: an operator who keeps a privacy notice says there that they are kept this long, or sets the new `SESSION_HISTORY_DAYS` alike on every role to the days it says, `0` to keep none, before the deployment moves (ADR-0256).

The sessions page lists past sign-ins. A session that ended is kept for the deployment's `SESSION_HISTORY_DAYS` and shown to its member under the living sessions: what it was, through which provider it signed in and from where, where it was last seen, and when and how it ended, signed out there, ended from another session, ended by a supervisor of an agent account, or left unused. The page shows the last ten, and the rest of them, up to the fifty the console answers, when asked. The hash of a session's token is removed the moment it ends. `GET /api/v1/sessions` gains `past` and `historyDays`, and `signedInWith` on every session; `SessionList` takes `past` and `historyDays`, and a living row says through what it signed in. `ShowMore` takes `pageSize`, as the list's `usePaged` was told.
