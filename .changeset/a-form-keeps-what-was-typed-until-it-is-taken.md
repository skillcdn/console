---
"@skillcdn/console": patch
---

A form keeps what was typed and chosen until the console took it. A comment on a task with its files, a plugin's secret (its value, or a key and its value), a new category, and a file put on a page with what to call it emptied their fields as they sent them: refused, as every comment in an archived project is, or sent on a connection that failed, what was written and chosen was gone, with the failure said above. Each is emptied once the console took it, and holds what it held until then.

A comment the console refused is said at its words, which take the focus back, where it was said at the top of the task's page, far from the form; so is a reviewer the console refused, said at the reviewer's field, which takes the focus at the end of a long form; and each such word is tied to its field, for a screen reader.

For a console of one's own: `CommentForm`'s `onSubmit`, `TaskThread`'s and `TaskView`'s `onComment`, `CategoryList`'s `onAdd` and `DocumentView`'s and `DocumentFiles`' `onAttach` may answer whether the console took it. `false`, or a promise that answers `false` or fails, keeps the form as it is; a handler that answers nothing is taken at its word, as before. `CommentForm` says a failure its handler fails with at the words, where `false` leaves it to whoever answered. `useAction` gives `send` beside `act`, a change under the page's busy state whose failure is handed back to the form it came from. `Picker` takes `errorId`, what was said wrong of the choice, read with the field.
