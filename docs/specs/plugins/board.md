# The board

A page of [the specification of plugins](../plugins.md), whose words it uses.

- `board.needs` says whether the plugin puts things on a board.
  Enabling one with `required` or `optional`, the administrator makes a project from `board.defaults` (the key, name and description in the workspace's languages, and the mark where the plugin names one, an icon of the pack on a colour, each edited as they like; private; they are its owner) or chooses one that exists, which keeps its own mark; several plugins may bind to one project.
  The install keeps the project's id, and the project's settings page shows the plugins bound to it.
- A plugin is on the projects the administrator names, all or a list, whatever pages and collections it has: one with no `level: project` page hears the events of those projects and reads there all the same.
  A project page is shown in those projects alone.
  Owners do not enable plugins in their projects.
  The projects it is on, with its board project, are the projects it reaches, as itself and for anyone, and no other ([ADR-0080](../../adr/plugin-permissions.md)): a person's call takes it nowhere it is not placed.
- What a plugin makes on a board carries its name: the console writes the link (`plugin_links`: plugin, kind, id) when `ctx.console.tasks.create`, `decisions.ask` or `documents.write` runs, the event carries `plugin = <key>` beside `actor` and `agent`, and the pages and the feed say "through <plugin>" (`plugin` on a task, a decision and a document as the API answers them).
  A person's call acts as the person, in the projects of the plugin's the person may see; a call a plugin makes for a person acts as the person, a member whatever they administer, and the event names the plugin that acted for them as `via`;
  a `console` caller, a job or a hook, and a plugin another calls as itself act as the administrator who enabled the plugin, who owns what it makes, within the plugin's projects alone, through no one.
  They go on, with the view they had, once that administrator is out or erased ([ADR-0352](../../adr/workspace.md)): the plugin is the workspace's until an administrator turns it off, and nobody who left does anything by it.
  A plugin changes, closes, comments or reads the answer of its own items only; it reads every item of its board projects with `board:read`, and by id, for a person, only what the person may see, as a listing shows them.
  Its documents go under `plugins/<key>/`; a write elsewhere is `plugin.forbidden`.
- A decision a plugin raises stays addressed as the plugin addressed it: no person addresses it anew (`decision.plugin_addressed`, [ADR-0096](../../adr/decisions-and-notifications.md)), and a hook with `board:read` hears `console:decision.addressed` for the others.
- A decision a plugin raises is a decision as any ([ADR-0042](../../adr/decisions-and-notifications.md)):
  addressed to the person named in `deciderId`, or to the several named in `deciderIds`, any of whom may answer and the first answer ending it ([ADR-0057](../../adr/decisions-and-notifications.md)), each an active person of the workspace,
  in the board project or not ([ADR-0068](../../adr/decisions-and-notifications.md)), else to whoever the call is made as, for an agent account to whoever answers for it, and to the administrator who enabled the plugin where it asks of its own accord; answered by anyone of the project, by those it is addressed to wherever they are, and by whoever manages one of them, up the reporting line;
  shown among each person's decisions and in `console work`, read and answered at `/decisions/<id>` and `GET /api/v1/decisions/<id>` by a person who may not see the project, which is where a plugin's page sends them (`frame.navigate("/decisions/<id>")`).
  The command that raised it returns `waiting` and exits with `3`, and the agent waits as it does for `ask`.
  The plugin learns of the answer through `on["console:decision.answered"]`, which `about` lets it map to its record, and whose `data` names the chosen option by its label (`option`) and by the key the plugin gave it (`optionKey`), for its own decisions with `board:decisions` alone, so that it reads the answer without comparing labels or asking again; the person's own answer has no key.
  A plugin never answers of itself; with `people:act` it answers for a person a decision on their plate (`ctx.console.decisions.answer`), with an option or with the words the person typed elsewhere (`own`), which the answer adds as one more option, marked as theirs.
  No decision waits for all of several: an approval that needs everyone is a decision for each person, raised one after the other by the plugin that needs it.
- A comment of a plugin's names members as anyone's does and tells them ([ADR-0338](../../adr/decisions-and-notifications.md)), but never the member it was written for, who is its author.
- What a plugin writes for people, a decision's question, body and labels, a task's title and body, a comment's body, is one text, in the language of whoever it is for ([ADR-0065](../../adr/pages.md)).
  It is held to what a member's is, its length and the characters a text takes ([Conventions](../rest.md#conventions)), a page of `documents.write` and the note of `decisions.answer` too, and refused as `plugin.invalid_args`.
  `ctx.console.people.get(id)` says a person's `language`: the one they chose, else the one the pages first saw them in, `null` until then, where the plugin decides, `ctx.console.workspace().language` by default, the workspace's language, which is the first of `languages` too ([ADR-0081](../../adr/pages.md)).
  Where several may answer, it chooses one of them.
  Whoever else reads the text reads it as written, as with what a person writes.
  A Korean sentence that carries a name, a title or a field writes its particle in the one form the word takes, as the console's own Korean does ([ADR-0137](../../adr/pages.md)):
  `asObject`, `asSubject`, `asTopic` and `asWay` of `@skillcdn/console/plugin`, and of `@skillcdn/console/plugin/web` for a page's words, are the functions the console writes its own with, and take the word and answer it with its particle.
- Whoever may use the plugin is a requester in its board project ([ADR-0080](../../adr/plugin-permissions.md)):
  a person's call, or a call a plugin makes for a person, raises a decision there with `ask` whether the person may see the project or not, and the decision reaches them as its raiser, at its own address and among the decisions they raised;
  nothing else of the project opens to them, and `tasks.create` and `documents.write` there are refused as for any project the person may not see (`plugin.not_found`).
- `ask`, `tasks.create` and `documents.write` may name, in place of the board project, a project the plugin is placed on that the caller may see: which project a matter belongs to is the plugin's to say.
- While a plugin's board project is archived ([ADR-0193](../../adr/workspace.md)), what the plugin makes or changes there is refused with `project.archived`, as anyone's is:
  the call on `ctx.console` throws a `PluginRefusal` whose `code` is that one, the console's own, which the plugin reads to say it in its own words, or lets through ([Limits and refusals](security-and-limits.md#limits-and-refusals)).
  What the console records of the plugin itself in that project, the `plugin.*` kinds, is kept as before, so the plugin is configured, upgraded by a new image, said to fail and disabled all the same.
  A plugin is enabled with no archived project as its board (`project.archived`).
- Two plugins on one project do not collide: each edits its own, reads all, writes in its own folder; one refers to another's work by reading, or through the other's `api`.
