---
"@skillcdn/console": patch
---

A form keeps what was typed and chosen until the console took it. A comment on a task with its files, a plugin's secret (its value, or a key and its value), a new category, and a file put on a page with what to call it emptied their fields as they sent them: refused, as every comment in an archived project is, or sent on a connection that failed, what was written and chosen was gone, with the failure said above. Each is emptied once the console took it, and holds what it held until then.

For a console of one's own: `CommentForm`'s `onSubmit`, `TaskThread`'s and `TaskView`'s `onComment`, `CategoryList`'s `onAdd` and `DocumentView`'s and `DocumentFiles`' `onAttach` may answer whether the console took it. `false`, or a promise that answers `false` or fails, keeps the form as it is; a handler that answers nothing is taken at its word, as before.
