---
"@skillcdn/console": patch
---

The plugin `console-plugin init` writes keeps a greeting as its greeter's own. The person's id goes in a field of its own, `personId`, which `owner` names; their name stays beside it in `by`, for the page to show; what the console itself greets has no owner; and the `greeted` event carries the record's id and nothing else. Before, the owner field held a login, which names nobody: the record was kept with no owner, and a `readOwn` role would have read none. A plugin started from the earlier template does the same in its own module, keeping `ctx.caller.person.id` in the field its `owner` names; the records it already keeps have no owner until a write puts the id there. From 0.7.0.
