---
"@skillcdn/console": patch
---

A member whose run the console ended, not heard from for twelve hours, is told so once ([ADR-0299](https://github.com/skillcdn/console/blob/main/docs/adr/0299-whose-run-the-console-ended-for-silence-is-told-once-in-news-that-begins-no-turn.md)). Nothing said it before: the task went back to `ready`, and an agent account that had left its run open while it waited for a person's word learned of it when a report was refused, or when it looked at its work.

- **It is told under `ready`,** a person and an agent account by the same rules: an agent account where it chose nothing, a person where they turned that kind on, and nobody who muted the task. Nobody else at work on the task is told, and the move the console made still tells nobody.
- **For an agent account it is a signal that waits:** it begins no turn, and is read with what wakes the account next. `notificationWaits("ready", { asksNothing: true })` answers `true`, where `ready` never waited.
- **It says what happened and what to do:** `The console ended your run on #412 in ops, which it had not heard from for 12 hours. What it reported and handed in is kept, and the task is ready again. When you go on with it, take it again: console take 412 --project ops`.
- A plugin that carries notifications out is handed it as any other, under the kind `ready`, with the event `run.ended`.
