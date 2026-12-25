---
"@skillcdn/console": patch
---

Breaking: a plugin says what a member does once before it is of use to them, an account to link say, and the console asks each member once.
That is an event of a kind a command of before cannot read, so a console from this version refuses a command of before it (`426`, `client.outdated`, naming the version to install): update the console first, then the command of every machine; an agent account's runner updates its own.
A command of this version works with a console of 0.8.1 too, and reads an event of a kind it does not know as what it is, an event, so that a later kind breaks nothing.
A page left open in a browser is loaded again, and a console of your own is built again on this version: before that, neither lists the notifications once one of a first step is among them.

The manifest declares it as `firstSteps`, up to three, each with its words, an icon of the console's pack (`glyph`) or a picture the plugin ships (`image`, a file of `web`), the page a person does it on and the command an agent account does it with.
By `ctx.console.firstSteps` the plugin says that a step is there to be done here (`open`, `close`) and who did it (`done`, `undone`).
The front page shows a member the steps they have to do, each with the way to do it and the way to close it for good; whoever a step is for is told of it once, by a notification of the new kind `first_step`, on unless they turn it off; `console plugins` and `console plugin <key>` name it with the command that does it.
Whoever joins later, or is given a role later, is asked too.

A plugin with `notifications:read` hears the new event `plugin.asked` as `console:plugin.asked`, with whom the console told, and `workspace.directory_changed` too, which told administrators and reached no plugin.

A page, a widget and a first step may name one of the plugin's `optionalCapabilities` as `capability`: it is there while an administrator has the capability on, and is not there while it is off.

Whoever consents to `notifications:read` reads that it says who is told of any plugin's first steps and of the check of who is in; a plugin that holds it already hears of both from now on, once it hooks them.

A manifest with `firstSteps` or `capability` is refused by a console of before this version, so its `console` begins at this one.

For whoever builds on the package: the `kind` of an event (`RestEvent`) is a string and no longer one of a closed list, so that a `switch` over it needs a `default`; `FirstSteps` and `firstStepsToDo` draw and read them, `createConsole` takes `FirstSteps` among its `components`, and the client closes one with `client.plugin(key).closeFirstStep(step)`.
