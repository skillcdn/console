# What a row of the design needs beyond its row

Read the part of each row your design has, before the row is designed; a design without the row needs none of it.

## A person must approve, choose or confirm: a decision

They find it among their decisions and answer it there, and whoever manages them up the reporting line may answer it too ([ADR-0068](/docs/adr/decisions-and-notifications.md));
raised in the board project for whoever called the command, in the project or not, who reads it back as its raiser and nothing else of the project, so that a requester needs no place in the project ([ADR-0080](/docs/adr/plugin-permissions.md));
a page sends a person to it with `frame.navigate("/decisions/<id>")`, which opens for them though the project does not;
`about` the record it is for, its question, body and labels written once, in the language of whoever is to answer:
`ctx.console.people.get(id)` says it as `language`, and where that is `null`, a person who has not opened the console yet, the plugin writes in `ctx.console.workspace().language`, the workspace's language,
`en` where an administrator set none as `languageSet` says ([ADR-0065](/docs/adr/pages.md), [ADR-0081](/docs/adr/pages.md));
the command answers `waiting`, the agent waits as the console's own `ask` is waited for, and the plugin hears the answer in a hook on `console:decision.answered` and goes on.
The plugin never answers one, and never computes what a person must choose.

## The console must tell the plugin something happened: a hook

Delivery is at least once: a handler reads the record first and does nothing twice, and the event's `id` (one across both streams) with its `attempt` is what it keeps to tell a delivery repeated; a service that says to come back later is told to the console as `retryAfterMs` on the refusal, and the next try waits that long.
A collection that grows with every event, deliveries, log lines, gets `retention: { days }` and `history: false`, so that it never reaches the quota.
What your plugin itself has to tell people away from the console, a request approved, a day changed, it sends to no messenger and no mail: it emits an event of its own, `ctx.events.emit(kind, data)`, with the ids of the record and of the people it is for,
and the plugin that carries notifications out, which holds `events:plugins`, hears it as `plugin:<key>:<kind>` and tells them ([ADR-0071](/docs/adr/decisions-and-notifications.md)).
Two plugins that both send reach one person twice; and `data` holds nothing secret, since every plugin with that capability hears it.
What waits for a person is a decision or a task, and the console tells of those itself.
A plugin that is that carrier does not work out itself whom to tell of what happens on the board: with `notifications:read` each console event carries `data.told`, whom the console told of it and under which kind, and it carries that to each, leaving out one that is `woken`, whom the console told itself.
`told` is the most there is to send: a kind a member turned off in the console's settings makes no notification, but of a task whose bell they turned on themselves, which `followed` says, so send to nobody `told` does not name.
What the console tells of its own accord, an agent account that does not run or a sign-in that ends, comes as `console:workspace.notified` with `data.notice`, the name and the sentence in each language and the page, ready to send: write no words of your own for it.
So do `console:agent.state_changed` and `console:agent.move_changed` (`people:read:all`) where an agent account was stopped, runs again or moves: send that `data.notice` to whom `told` names, and nothing where the event has none.
Which of it a member wants from your plugin is your plugin's setting and none of the console's, whose settings name no plugin:
offer it on a page of your own and as a command of your plugin, since an agent account chooses from the command, keep it in your own records or tables by `personId` and kind (the kinds are `NOTIFICATION_KINDS` of `@skillcdn/console/api`), and leave out of what you send whoever turned a kind off there;
show as off what is off in the console, which a member's own call reads of theirs (`ctx.console.notifications.settings()`), since nothing of it comes to send;
whether a task a member turned on themselves is sent whatever that setting says is yours to decide, and `followed` is how you tell.
The event itself still arrives, whoever was told, so let what the handler does besides sending go on.
What to say is in the event (`board:read`): `data` is the feed's line, a comment's or a verdict's first words as `excerpt`, and it names what to read for more,
`commentId` for a comment and for a verdict's words (`ctx.console.comments.get(id)`, the words whole) and `runId` on the move a run's end made, with the run's first closing words as `excerpt` where it put the task up for review (`ctx.console.runs.get(id)`, its `summary`).
A `task.updated` carries `changes`: what each field in `fields` was and became (`{ from, to }`, ids and keys, `null` for none; `workers` as `{ added, removed }`) and for `body` a unified diff of the lines that changed (`diff`, with `cut: true` where its bound cut it), the values of that change where `tasks.get` answers the task as it is now;
show the diff as text in a block of code.
A decision's context shows a picture where it names one of its `files`: `ctx.console.decisions.file(decisionId, fileId)` answers that file with its `bytes`, for a plugin that carries the decision elsewhere with its pictures; `get` says each file's size and type first, and the bytes go nowhere without `outbound:<host>`.
A message that shows a picture asks for its preview, small enough to send: `decisions.file(decisionId, fileId, { preview: 1024 })`, and the same of a comment's picture (`comments.file`) and of one a run's closing words name (`runs.file`), which answer nothing but the preview; `null` is said by the picture's name.

## The plugin must call out: secrets, tokens and addresses

The console keeps the secrets of the exchange: what an answer gives back that is secret, the tokens of an exchange, sealed by the console into `secret` settings with `seal` before the plugin reads the answer, with their expiry,
the answer's `sealed` saying what became of each (a token endpoint is asked for JSON, since the body of an answer that is no JSON is withheld), and sealed again by a job that reads `ctx.secrets.status(name)`;
what the same answer hands out that the plugin has no use for, a verification token beside the secret it seals, named in `withhold` and taken out by the console before the plugin reads the answer, kept nowhere, the answer's `withheld` saying what became of each ([ADR-0264](/docs/adr/plugin-outbound.md)),
in a plugin whose manifest's `console` starts at `>=0.7.0`, since an older console reads past it, which `console-plugin check` refuses otherwise ([ADR-0273](/docs/adr/plugin-outbound.md));
a token per installation of a service, one for each workspace an app is installed in, a `secret` setting declared `keyed: { max }`, sealed under the key the same answer names (`seal: { <setting>: { path, key: "$.team.id" } }`), put in by its key (`secret: { name, key, as }`), listed with `ctx.secrets.keys(name)`,
forgotten with `forget(name, key)` when the installation is gone, and an upgrade's `move(name, key)` keeping the one value of before under a key ([ADR-0111](/docs/adr/plugin-outbound.md));
a callback the service is to call is `ctx.endpoints.url(name)`, the full address of one of the plugin's endpoints, and a link back to the console starts from `ctx.console.workspace().url`.

## It reads another plugin as itself

A role of another plugin, asked in the manifest's `grants` with why, is held as itself from a job or a hook, with `ctx.plugin.grants` saying what was granted ([ADR-0072](/docs/adr/plugin-permissions.md)).

## People look at it: a page or a widget

A **page** (level `workspace` or `project`) or a **widget** on the front page,
which declares the `sizes` it comes in, at least one of them no wider than four cells, which is all a phone has (`small` 2×2, `medium` 4×2, `large` 4×4, `wide` 8×2, `full` 8×4, square cells of the page's grid),
is first seen at its `defaultSize`, which the console never enlarges ([ADR-0147](/docs/adr/pages.md)),
and lays itself out for the one it has (`frame.context.size`, `frame.onSize`), since the person arranges the page ([ADR-0061](/docs/adr/pages.md)):
it shows records and calls commands and queries through the bridge; the logic stays in the server module, so that the command line and the pages do the same thing.

## It reads or names people of the whole workspace

A plugin that holds `people:read:all`, for a hook or a job, reads everyone in a person's call too, which is more than that person sees on a console that keeps its people apart:
whatever a page or a command shows its caller of the people, a calendar of who is away, a list, a picker, is read with `seenByCaller: true` (`ctx.console.people.list({ seenByCaller: true })`, and the same option on `get`,
`granted` and the teams), the people the console's own page shows that member ([ADR-0168](/docs/adr/plugin-permissions.md)), and the whole directory is kept for what the plugin itself decides, as whom a request goes to.
A command by which a role of the plugin names people of the whole directory, an enrolment say, takes them as `arg.person({ anyone: true })`:
the console resolves the login among everyone for a caller who holds one of the command's roles by a grant that names whom it is for, by the reporting line or as an administrator, and in the caller's view for whoever runs it as every member does, the default role and a grant to everyone among them;
so such a command names its roles, and a plain `arg.person()` stays one the caller may see ([ADR-0185](/docs/adr/plugin-permissions.md)).
Where "everyone" is the plugin's own to reach, a notice say, `ctx.console.workspace().peopleVisibility` says whether that is more than any one member sees, to tell the administrator.
