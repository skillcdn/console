---
"@skillcdn/console": patch
---

The plugin `console-plugin init` writes shows who greeted by their name as it is now. A greeting keeps its greeter's id alone, and the query `latest` reads each name by it through `ctx.console.people.get`, so that a name changed afterwards is the name shown. The plugin asks `people:read` for it, which an administrator consents to when they enable it. A greeting an older template kept, with a name and no id, shows that name; one whose greeter the reader may not see shows "someone"; what the console greeted itself, "the console". From 0.7.0.
