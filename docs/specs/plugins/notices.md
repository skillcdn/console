# Notices

A page of [the specification of plugins](../plugins.md), whose words it uses.

A notice is what a plugin has to say to a member on the console's front page: an account to link before the plugin is of use to them, a connection that broke, something that was shared with them ([ADR-0337](../../adr/decisions-and-notifications.md)).
The manifest declares it, words and all; the plugin says when it stands and when it is over; and the console does the rest: it finds whom the notice is for, shows it on their front page and tells them of it once.

## What the manifest says

`notices` holds up to `MAX_PLUGIN_NOTICES` (10), each:

| Field | Rule |
|---|---|
| `key` | as every key; one notice of the plugin's |
| `to` | whom it is for: `everyone` who holds one of its roles, where it is left out; `administrators`, of the workspace; `named`, those the plugin names as it shows it |
| `tone` | what it is to its reader: `todo`, something to do, where it is left out; `info`, something to know; `warning`, something that is wrong until somebody acts |
| `tell` | whether the console tells of it by a notification too; `true` where it is left out |
| `name` | what it is, in a few words ("Link your account"), per language |
| `description` | a sentence about it, per language, in which values may stand (`{count}`), `MAX_NOTICE_VALUES` (5) at most over all its languages |
| `action` | the word on the button to its page, per language; the console's own ("Open") where left out |
| `glyph` | the icon beside it, one of the console's pack by its name (`link`; the pack is `@skillcdn/console/icons`); a name this console does not have, or none, is the tone's own icon |
| `image` | a picture the plugin ships, in the icon's place, a messenger's own mark say: an `.svg`, `.png` or `.webp` file, square, by its path in `web`; where the picture does not come, the icon stands there |
| `page` | the page a person sees to it on, one of the plugin's of the level `workspace` |
| `command` | the command an agent account sees to it with, one the server module defines |
| `roles` | the roles it is for; every role of the plugin's where left out; one for the administrators names none |
| `capability` | one of `optionalCapabilities`, without which the notice is not there |

A notice that names neither `page` nor `command` is only read.
A value's name is a lowercase letter followed by letters and digits, and it stands in the description alone: the name is what the bell and the feed say of the notice, and what a plugin says of a member is in neither.
`console-plugin check` refuses a notice whose `command` the module does not define, and one whose `image` is not in the bundle.

```json
"notices": [
  {
    "key": "link",
    "name": { "en": "Link your messenger account" },
    "description": { "en": "What the console tells you then reaches you there too." },
    "action": { "en": "Link" },
    "image": "messenger.svg",
    "page": "account",
    "command": "link"
  },
  {
    "key": "disconnected",
    "to": "administrators",
    "tone": "warning",
    "name": { "en": "The messenger is disconnected" },
    "description": { "en": "Nothing has reached {place} since its token was refused." },
    "action": { "en": "Connect it again" },
    "page": "connection"
  }
]
```

## Whom a notice is for

A notice stands for a member where all of this holds:

- the plugin is enabled, holds the notice's `capability`, and shows the notice, for all it is for or for them by name;
- it is for them, by `to`.
  For `everyone`, they hold one of its roles by a grant, by `defaultRole` or by the reporting line: an administrator, who may use every role, has nothing to see to in a plugin by administering alone.
  For `administrators`, they administer the workspace.
  For `named`, the plugin named them, and they may use the plugin in one of its roles;
- where it has a `page` or a `command`, there is a way for them to see to it: for a person the `page`, which they may see, for an agent account the `command`, which it may run;
- it is not over for them: its time is not up, the plugin did not clear it, and they did not close it.

The plugin's answer (`notices` of `GET /api/v1/plugins`) names the ways the asker may use, `page` and `command`, each `null` where they may not or the notice has none, and holds the description with its values in it.
It is asked anew each time, so that whoever joins, or is given a role, while a notice for everyone stands is shown it too.

## What the plugin says

By `ctx.console.notices`, in any of its calls, a person's, a job's or a webhook's, and with no capability, since it says what the plugin knows, in the words an administrator read as they enabled it, and answers nothing of anyone:

- `list()`: every notice of the manifest, each `{ key, shown }`.
- `show(notice, { people?, occasion?, values?, until? })`: the notice stands.
  `people` says whom a notice for `named` is shown to, `MAX_NOTICE_PEOPLE` (500) ids a call at most, and one of nobody here is passed over.
  `values` gives every value the description has room for, and no other: a number, or a line of `MAX_NOTICE_VALUE_LENGTH` (80) characters at most.
  `until` is a moment, as ISO 8601 writes one, from which it stands no more; within half a minute an open page shows it no more and what told of it is read.
- `clear(notice, { people?, occasion? })`: it is over, for everyone, or for the members named: they did what it asks, or it is taken back from them.

Each may be said again to no effect; shown again with other values, it says those.
A version of the plugin whose description asks for one more value shows the notice again: until it does, the value's name stands there.
A key the manifest does not declare, and anything else than this, is `plugin.invalid_args`.

Of a notice for everyone or for the administrators, one thing is said to all, and `people` says who of them stands otherwise.
`clear` with `people` says that these have nothing to see to in it, and may be said before the notice is shown, with the `occasion` it will be shown for: so that nobody is told of what they have done, a plugin says who did it first, and shows the notice after.
`show` with `people` and nothing else says that it stands for them again, an account of theirs unlinked say.

`occasion` is what the notice is about this time: a year, a day, an id of the plugin's own, `MAX_NOTICE_OCCASION_LENGTH` (100) characters at most.
Shown again for the same occasion, or for none, it is the same notice: whoever closed it, or was told of it, is not again.
Shown for another, it is one nobody has seen, and what told of the one before is read.
A connection that breaks a second time is another occasion; the same one found broken every hour is not.
While a notice stands, a `clear` for an occasion that is not the one it stands for changes nothing, so that what is over late does not take back what was shown since; one that names no occasion is of whichever stands, and where none does, of the last each member knows, which for one who closed none and was told of none is none: whoever says ahead who did a thing names the occasion.
A plugin that began to name the occasions of a notice goes on naming them, since a `clear` cannot name the lack of one.
The console keeps one occasion of a notice for each member, the last: shown again for one before that, it is one they never saw.
The occasion goes to whoever the notice is shown to, though no page shows it, so it holds nothing they may not read.

Purging the plugin forgets all of it, the notifications that told of its notices too; disabling it and enabling it again does not.

## What a member sees

- The front page shows, over the tiles, a line for each notice that stands for them: the picture or the icon, the name, the plugin's name with the description, a button to the notice's page where it has one, and one that closes it.
  What is wrong stands first, then what is to do, then what is to know, and the first three are shown, with a button to the rest.
  They are no tiles, and are not there while the page is arranged.
- Closed, it is shown no more to that member for that occasion, whatever the plugin says of it after.
  What is closed is the occasion the member was shown: a page left open on it closes nothing that came in its place.
  An agent account closes one with `console plugin <key> close-notice <notice>`, which `console plugin <key>` names to it beside each that no command sees to.
  To a person's own agent it names no such thing: what stands for a person is theirs to read.
- Whoever it is for is told of it once for an occasion, within about a minute, later only where many are told at once or a process has just started: a notification of the kind `plugin`, on unless they turned the kind off, which a plugin with `notifications:read` hears as it hears the others and may carry on.
  Of one notice a member is told once an hour at most, whatever the occasions: a later one is on their front page meanwhile, and is told, where it stands still, when the hour is over.
  An agent account is told as its board tells it anything, with the command to run; a notice that names no command is news, which waits for what wakes the account next.
- A notification not read yet is read as the notice is over for them, by them or by the plugin.
  Where it was over before the notification was made, or about something else by then, or the plugin was off, they were told nothing, and are told once it stands for them again.
- An open page shows a notice, and shows it no more, as that changes.
- `console plugins` and `console plugin <key>` name the notices that stand for the reader, and with which command or on which page each is seen to, the second with the key of each.

The telling is one event of the feed, `plugin.notified`, for all who are told together, `NOTICE_TOLD_AT_ONCE` (100) at most, the next hundred half a minute later.
It says which notice and how many (`notice`, `members`), and neither whom nor with which values.
A process tells from three minutes after its start (`NOTICES_AFTER_START_MS`): while a version replaces the one before, a process of that one, which knows of no notice, would read the event and tell nobody, and nobody is told twice.
