---
"@skillcdn/console": patch
---

Breaking: a store of kept words given to the command (`CliIo.unsent`) must answer `sent(place, { alone, rest })`, which the command asks once words stand at a place, or a thread it opened for them does.
It takes away what was kept to go to the place, or with `alone` what is kept under the place's own key and nothing else, and keeps `rest`, what is left of the sending, in the same writing, under the `key` it names and with its `to`, where the words go, which `load` answers too.
It answers `{ took, kept, marked, saved }`, with `unread: true` where what is kept could not be read; `load` rejects there, which is not known to be nothing, and `remove` is asked no more.
A store built against 0.8.0 has no `sent`: the command fails with it once the words were sent, so they are not to be sent again on that failure.
