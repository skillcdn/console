# The bridge

A page of [the specification of plugins](../plugins.md), whose words it uses.

The console's page and the frame speak over `postMessage`, every message `{ v: 1, t, ... }`; the page accepts messages from the frame's `contentWindow` alone, the frame from the origin in `data-console` alone.

| From | `t` | Carries |
|---|---|---|
| the page | `init` | `plugin: { key, version }`, `page` or `widget` (with `size`, the size the widget has, [ADR-0059](../../adr/plugin-frames.md)), `project?: { key, name }`, `person: { id, login, name, language, admin }` |
| the page | `result` | `id`, `ok`, `value` or `error: { code, message, data? }` |
| the page | `event` | `kind: "records" \| "command" \| "plugin"`, `data`: something of this plugin changed. |
| the page | `theme` | the tokens, when the console's look changes |
| the page | `path` | `path`, when the console navigated within this page's address |
| the page | `size` | `size`, when the widget has another of the sizes it comes in: the person chose it, or the page's width changed the grid |
| the frame | `ready` | nothing; the page answers with `init` |
| the frame | `unavailable` | nothing; the page shows a line of its own in place of the frame. The document the console serves when there is nothing to show says it: a plugin that is off, a page or a widget it has not |
| the frame | `call` | `id`, `method`, `params`: `command` (`name`, `args`), `query` (`name`, `args`), `records.list`, `records.get`, `records.versions`, `files.get` (`id`; the bytes come back transferred), `files.put` (`bytes`, `name`, `type`; a handle comes back), `people.picture` (`id` of a member; the bytes, their type and `kind`, `person` or `agent`, come back, the bytes transferred) |
| the frame | `navigate` | `path`: a path of the console's, which the page follows in place; a URL is refused |
| the frame | `resize` | `height`, which the page gives a page's frame; a widget fills the cells its size gives it, and its height is not read |
| the frame | `title` | `text`, for the document's title |
| the frame | `download` | `id` of a file, which the page downloads |
| the frame | `subscribe` | `kinds`, to receive `event` |

Three of these need more than their row:

- `init`: `workspace: { name, language, languages, timeZone, weekStart, firstDay }` (`language` the workspace's language, `en` where none is set, first in `languages`;
  `firstDay` the day a week begins on as the console's own calendars have it, the workspace's setting or, on `auto`, the device's, 1 for Monday to 7 for Sunday, for a calendar to start from), `roles`, `path` (what follows the page in the address), `language`, `theme: { [token]: value }`.
- `result`: the message is in the person's language where the refusal is the console's.
  A value refused for a character that does not show has `data: { character: { codePoint, line, at, field } }`, `field` the argument's name, for the page to say it beside that field of its form.
- `event`: `command` and `records` come from the feed of the project the page is on, on every `plugin.command` of the plugin there.
  That event is written in the plugin's board project alone, one for each command: a page of another project the plugin is on, a page of the workspace and a widget hear of none, and a record written by a job, a hook, an endpoint or a call of another plugin makes none.
  For its frames to read such a change again, the plugin emits an event of its own (`ctx.events.emit`).
  `plugin` comes from `GET .../plugin-events`, asked for when the console says that the plugin emitted ([ADR-0316](../../adr/live-pages.md)) and every half a minute where the page hears nothing, while a frame of the plugin listens and the page is in view, once for all the plugin's frames on the page, from where its events stood when the first of them listened.

The page acts on these messages of a frame's alone, and anything else a frame sends is dropped unread.
A link is not among them: a frame opens its links itself, with `open(url)` below.

The page performs every `call` with the person's session under `/api/v1/plugins/<key>/` only; a method or a path outside it is refused before any request, as `plugin.forbidden`.
A page thus holds exactly the authority of its plugin's server module, as the person using it.

`@skillcdn/console/plugin/web` is the frame's side:
`connect()` says `ready`, waits for `init`, and resolves to `{ context, call, command, query, records, files, people, navigate, open, download, setTitle, onEvent, onTheme, onPath, onSize, close }`, applies the tokens to `:root` and the language to the document,
and watches the body's height, said as the body is drawn and rounded up to a whole pixel, so that the frame of a page is never shorter than the page; it depends on nothing, and a refusal arrives as a `PluginBridgeError` with the console's code.
`open(url)` opens a web or a mail address, absolute, of one line and `MAX_BRIDGE_URL_LENGTH` characters at most (`plugin.forbidden` otherwise), in a new tab from the frame itself, with no opener and no referrer, for a link a person pressed:
the browser holds the frame to a press in it, as it holds any page that opens a window, so that no window opens on the frame's own time or for a press elsewhere on the page, and the call is refused with no recent press where the browser can say so ([ADR-0078](../../adr/plugin-frames.md)).
`@skillcdn/console/plugin/web/react` adds `usePlugin()` for a plugin that chooses React.
`people.picture(id)` answers `{ src, kind }`, which it keeps for the life of the frame, or `null` for a person with no picture to show.
`src` is a `blob:` address for an image, and `kind` says whose it is: a `person`'s, as their provider has it, or an `agent` account's, a PNG of 128 pixels a side that the console's page draws as it draws the account around the frame ([ADR-0063](../../adr/plugin-frames.md)).
The console shows a person's round (`sc-avatar`) and an agent account's as a soft square (`sc-avatar sc-avatar-drawn`), so that the two are told apart at a glance; a frame that shows faces does the same.
A page renders nothing a person wrote as HTML, as the console's own pages do not.
