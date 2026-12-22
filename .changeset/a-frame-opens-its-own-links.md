---
"@skillcdn/console": patch
---

Breaking: the console's page no longer opens a link for a plugin's frame that asks it to over the bridge. The message `open` is one the page does not know and drops unread, as any other: the type `BridgeToPage` of `@skillcdn/console/plugin/web` holds no such message, and `isBridgeToPage` answers `false` for one. Only a bundle built with a package before 0.4.6 asked the page, and no plugin enabled on a console of this line is one, since a plugin is built and published again for the line. What to do is what publishing for the line does already: build the web bundle with the current package, where `open(url)` of `connect()` opens a web or a mail address in a new tab from the frame itself, called from the press that asks for it.
