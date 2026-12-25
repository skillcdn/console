---
"@skillcdn/console": patch
---

Breaking: a plugin says what it has to say to a member on the console's front page, an account to link before it is of use to them or a connection that broke, and the console tells each member of it once.
That is an event of a kind a command of before cannot read, so a console from this version refuses a command of before it (`426`, `client.outdated`, naming the version to install): update the console first, then the command of every machine; an agent account's runner updates its own.
A command of this version works with a console of 0.8.1 too, and reads an event of a kind it does not know as what it is, an event, so that a later kind breaks nothing.
A page left open in a browser is loaded again, and a console of your own is built again on this version: before that, neither lists the notifications once one of a plugin's notice is among them.

The manifest declares them as `notices`, up to ten, each with its words, whom it is for (`to`: `everyone` of its roles, the `administrators`, or those the plugin has `named`), what it is to them (`tone`: `todo`, `info` or `warning`), an icon of the console's pack (`glyph`) or a picture the plugin ships (`image`, a file of `web`), and the page a person and the command an agent account sees to it with; one that names neither is only read.
By `ctx.console.notices` the plugin says that one stands (`show`) and that it is over (`clear`), for everyone or for some, what it is about this time (`occasion`), the values in its description (`values`) and until when it stands (`until`).
The front page shows a member the notices that stand for them, what is wrong first, each with the way to see to it and the way to close it.
Whoever a notice is for is told of it once for each occasion, and once an hour at most, by a notification of the new kind `plugin`, on unless they turn it off; `tell: false` in the manifest keeps it to the front page.
`console plugins` and `console plugin <key>` name them with the command, and `console plugin <key> close-notice <notice>` closes one that is only read; so no command or query of a plugin may be named `close-notice`.
Whoever joins later, or is given a role later, is shown a notice for everyone and told of it too.

A plugin with `notifications:read` hears the new event `plugin.notified` as `console:plugin.notified`, with whom the console told, and `workspace.directory_changed` too, which told administrators and reached no plugin.

A page, a widget and a notice may name one of the plugin's `optionalCapabilities` as `capability`: it is there while an administrator has the capability on, and is not there while it is off.

Whoever consents to `notifications:read` reads that it says who is told of any plugin's notices and of the check of who is in; a plugin that holds it already hears of both from now on, once it hooks them.

A manifest with `notices` or `capability` is refused by a console of before this version, so its `console` begins at this one.

For whoever builds on the package: the `kind` of an event (`RestEvent`) is a string and no longer one of a closed list, so that a `switch` over it needs a `default`; `PluginNotices` and `pluginNoticesToShow` draw and read them, `createConsole` takes `PluginNotices` among its `components`, and the client closes one, as it was shown, with `client.plugin(key).closeNotice(notice)`.
