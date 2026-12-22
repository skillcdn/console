---
"@skillcdn/console": patch
---

`fill_secret` types a secret into a field that a snapshot of the page gives no uid: a sign-in whose fields are in a frame of the page's own host that the snapshot does not open. Such a field is named by `selector`, a CSS selector, with `frame`, the CSS selector of its iframe in the page's own document, in the place of `uid`; `selector` alone names a field of the page's own document. The value passes the agent no more than before, and the field is held to the rule of a field with a uid: the page proves its host by https, the secret is typed at the host it belongs to and at no other, and a frame is read into only where it is a page of that host. A frame of another site, a frame nested in one, a selector that finds no field or several, and an element that is no field a text is typed into are refused, each with what to do next.

A field named so is typed into by the keys of the browser program's `type_text` alone, so a secret of several lines is not typed that way. Where the page went on before the field could be asked whether it took the keys, as a form that sends itself does, the tool's answer says so, and what to do where the page that shows then is not the service's.
