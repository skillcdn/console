---
"@skillcdn/console": patch
---

A window left open no longer mixes two people where somebody else signs in at another window of the same browser ([ADR-0334](https://github.com/skillcdn/console/blob/main/docs/adr/sign-in.md)).
Before, it kept showing what it had read for the person before and read on as the other, for up to five minutes, and a form sent from it was written in the other's name.
Now the browser's windows tell each other who is signed in, so it opens anew for the other at once, and one that was signed out says so at once.
What the pages read and write names whom it is made for (`console-person`), and a console answers nothing and does nothing for a page of somebody else's: `401`, `auth.another_person`.
What was asked for the person before and is answered once the pages are the other's is laid on no page: whoever asked is refused with the same code.
The two streams of events, and a picture or a file the browser opens by its address, carry no header and name nobody.
A project's settings and its mark are written one right after the other, where the page read its lists between the two.

For whoever builds on the package: `ConsoleClient` has two optional members, `shownTo(personId)`, which says whom what is asked from then on is for, and `onSignedOut(hear)`, which hears of every request refused with `401` but the one that asks who is signed in; `useConsoleData` uses both.
The `updateProject` of its actions takes the mark beside the settings, `null` to take it away.
`PERSON_HEADER` is a new export of `@skillcdn/console/api`, and the language packs have one word more, `errors["auth.another_person"]`.
A client with a token of its own names nobody and is answered as before.
