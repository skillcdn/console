---
"@skillcdn/console": patch
---

A page left open says that the console has moved to a new version.
Before, it knew nothing of it, and a person had to be told to load it again.
A mark in the page's head, on every page and wherever it is scrolled to, opens to say so and to load the new version; the page never loads itself again, since what is typed and not sent goes with it.
On a phone the same place says that the person is signed out, whose words stand where the page begins and are not seen further down.

For whoever builds on the package: `Shell` takes `notice`, which stands first at the end of the head and which the default pages fill, and a frame of your own shows `props.notice` to have both; `HeadNotice` draws one.
`ConsoleData.newVersion` is the latest version the console said, where it is later than the one the page was opened on, and `consoleVersion` is now said with who is signed in too.
The language packs have five words more: `common.newVersion` and `common.signedOut.mark`.
