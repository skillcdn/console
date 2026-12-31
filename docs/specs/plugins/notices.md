# Notices

A page of [the specification of plugins](../plugins.md), whose words it uses.

A notice is what a plugin has to say to a member on the console's front page: an account to link before the plugin is of use to them, a connection that broke, something that was shared with them ([ADR-0337](../../adr/decisions-and-notifications.md)).
The manifest declares it, words and all; the plugin says when it stands and when it is over; and the console does the rest: it finds whom the notice is for, shows it on their front page and tells them of it once.
What broke of the plugin itself is the console's own to say, to the administrators ([notices of the console's own](../rest/notices.md)): both are one list, those of one tone with the console's first.

## What the manifest says

`notices` holds up to `MAX_PLUGIN_NOTICES` (20), each one kind of thing the plugin has to say, to however many people and about however many things ("How much a plugin may say", below):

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
| `command` | the command an agent account sees to it with, one of the server module's `commands` and none of its `queries` |
| `roles` | the roles it is for; every role of the plugin's where left out; one for the administrators names none |
| `capability` | one of `optionalCapabilities`, without which the notice is not there |

A notice that names neither `page` nor `command` is only read.
A value's name is a lowercase letter followed by letters and digits, and it stands in the description alone: the name is what the bell and the feed say of the notice, and what a plugin says of a member is in neither.
`console-plugin check` refuses a notice whose `command` the module does not define as a command, and one whose `image` is not in the bundle.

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

- `list()`: every notice of the manifest, each `{ key, shown }`: whether it stands, one shown by name for anyone still.
- `show(notice, { item?, people?, occasion?, values?, until? })`: the notice stands.
  `item` says which of several things it is about, by an id of the plugin's own, `MAX_NOTICE_ITEM_LENGTH` (200) characters at most, and no `.` or `..` ("Several things at once", below).
  `people` says whom a notice for `named` is shown to, `MAX_NOTICE_PEOPLE` (5,000) ids a call at most, and one of nobody here is passed over; whoever it was shown to before has it still.
  `values` gives every value the description has room for, and no other: a number, or a text.
  A text is somebody's words maybe, a title say: it is put on one line, and of a long one the first `MAX_NOTICE_VALUE_LENGTH` (80) characters are shown, the last of them an ellipsis; of one that says nothing, a title left empty say, an ellipsis is.
  `until` is a moment, as ISO 8601 writes one, from which it stands no more; within half a minute an open page shows it no more and what told of it is read.
  It answers `{ gaveWay }`, how many items stand no more for this one ("Several things at once").
- `clear(notice, { item?, people?, occasion? })`: it is over, for everyone, or for the members named: they did what it asks, or it is taken back from them.
  What it does not name it is of every one of: of each item that stands, where it names none.

Each may be said again to no effect; shown again with other values, it says those.
A version of the plugin whose description asks for one more value shows the notice again: until it does, the value's name stands there.
A key the manifest does not declare, and anything else than this, is `plugin.invalid_args`.

Of a notice for everyone or for the administrators, one thing is said to all, and `people` says who of them stands otherwise.
`clear` with `people` says that these have nothing to see to in it, and may be said before the notice is shown, with the `occasion` it will be shown for: so that nobody is told of what they have done, a plugin says who did it first, and shows the notice after.
Said ahead, it names the `item` too where the notice will be shown for one: no item stands yet that it could be of.
What a `clear` says of a member of such a notice holds for the occasion it was said for: shown for that one again, with other values too, the notice is still over for them, and shown for another it stands for them as for everyone.
`show` with `people`, and an `item` where it is of one, and nothing else says that it stands for them again, an account of theirs unlinked say.

`occasion` is what the notice is about this time: a year, a day, an id of the plugin's own, `MAX_NOTICE_OCCASION_LENGTH` (100) characters at most.
Shown again for the same occasion, or for none, it is the same notice: whoever closed it, or was told of it, is not again.
Shown for another, it is one nobody has seen, and what told of the one before is read.
A connection that breaks a second time is another occasion; the same one found broken every hour is not.
While a notice stands, a `clear` for an occasion that is not the one it stands for changes nothing, so that what is over late does not take back what was shown since; one that names no occasion is of whichever stands, and where none does, of the last each member knows, which for one who closed none and was told of none is none: whoever says ahead who did a thing names the occasion.
A plugin that began to name the occasions of a notice goes on naming them, since a `clear` cannot name the lack of one.
The console keeps one occasion of each item of a notice for a member, the last: shown again for one before that, it is one they never saw.
The item and the occasion go to whoever the notice is shown to, the item in the address of the notice's page, so they hold nothing they may not read.

Purging the plugin forgets all of it, the notifications that told of its notices too; disabling it and enabling it again does not.

## Several things at once

A notice that names no `item` says one thing at a time to a member: shown to them again, it says what it was shown with last.
That is right for what there is one of, an account to link or how many tasks wait (`{count}`).

Where there may be several, a document that was shared, a connection of three that broke, each is an `item`:
each stands beside the others with its own values, its own `occasion` and its own `until`, is closed by the member on its own, and is cleared by the plugin on its own.
The button of each leads to the notice's page with the item after it, `/plugins/<key>/<page>/<item>`, written as `encodeURIComponent` writes it: the page's frame has `/<item>`, written so still, as its [`path`](the-bridge.md), and opens that one.
To an agent account `console plugin <key>` names the item beside what it says where the notice has a command, which may ask for it.
A document shared with two people is one item shown to both; two documents shared with one of them are two items.
Of a notice for `named` each member is shown what the call that named them said: one item is shown to two people with a due day each by a call for each.

- `MAX_NOTICE_ITEMS` (20) of a notice stand at once for a member, and of a notice for everyone, at once for them all: of more, the one that was shown first gives way, as if the plugin had cleared it, and `show` answers how many did, over all the members it was shown to.
  One whose `until` is past takes no room.
  What comes by the dozen is better one notice that says how many there are and leads to the plugin's page.
- An item is what the thing is and stays, a connection; an `occasion` is what happened to it this time, that it broke today.
- What is over is kept for a while: of the items of a notice that stand no more for a member, the last hundred they closed, and the last hundred of the others.
  One of before that, shown again, is one they never saw.
  An item that gave way before they were told of it is kept as none.

## How much a plugin may say

No bound is on how many people a notice reaches, and none is met in silence but where this says so.

| What there is more of | What bounds it | Beyond it |
|---|---|---|
| kinds of notices | `MAX_PLUGIN_NOTICES`, 20 | the manifest is refused |
| people a notice for everyone, or for the administrators, is for | nothing | |
| people one call names | `MAX_NOTICE_PEOPLE`, 5,000 | the call is refused; another call goes on with the rest, and takes nothing from the first |
| people each told something of their own | a call for each, as many as the call or the job has time for | a job has five minutes, and [the calls on `ctx`](security-and-limits.md#limits-and-refusals) are 4 at once and 1,000 waiting: a few at a time, not all together |
| things one notice is about at once, for one member | `MAX_NOTICE_ITEMS`, 20 | the one shown first gives way, and the call answers so |
| values in a description, and their length | `MAX_NOTICE_VALUES`, 5; 80 characters | the manifest is refused; the text is cut |
| an item and an occasion | 200 characters, and 100 | the call is refused: they are the plugin's own ids and nobody's words |
| members told at once | `NOTICE_TOLD_AT_ONCE`, 100 an event, `NOTICE_EVENTS_A_PASS`, 5 events of a notice in half a minute | the rest are told in the next half minutes; the front page has it at once |
| what a member is told by the bell | of one notice once in five minutes, for all that is new; of one item once an hour | what comes meanwhile is on their front page, and is told after |
| what stands over a member's tiles | the first three, the first on a phone | a button shows the rest |

## What a member sees

- The front page shows, over the tiles, one card with a line for each notice that stands for them: the picture or the icon, the name, the plugin's name with the description, the way to the notice's page where it has one, on its item where it names one, and the way to close it.
  What is wrong stands first, then what is to do, then what is to know, and the first three are shown, on a phone the first alone, with a button to the rest.
  Among those of one tone the last item of each notice stands before the second of any, so that one notice about many things folds no other away.
  They are no tiles, and are not there while the page is arranged.
- Closed, it is shown no more to that member for that occasion, whatever the plugin says of it after.
  What is closed is the item and the occasion the member was shown: a page left open on it closes nothing that came beside it or in its place.
  An agent account closes one with `console plugin <key> close-notice <notice>`, which `console plugin <key>` names to it beside each that no command sees to: every item of it that stands, each named in the answer by what it says, so that one that came since is not closed unread.
  To a person's own agent it names no such thing: what stands for a person is theirs to read.
- Whoever it is for is told of it once for an occasion of an item, within about a minute, later only where many are told at once or a process has just started: a notification of the kind `plugin`, on unless they turned the kind off, which a plugin with `notifications:read` hears as it hears the others and may carry on.
  All that is new to a member of one notice is told together, by one notification, and nothing more of that notice for five minutes; of one item they are told once an hour at most, whatever the occasions.
  What comes meanwhile is on their front page, and is told, where it stands still, when that is over.
  An agent account is told as its board tells it anything, with the command to run; a notice that names no command is news, which waits for what wakes the account next.
- A notification not read yet is read as all it told them of is over for them, by them or by the plugin.
  Where it was over before the notification was made, or about something else by then, or the plugin was off, they were told nothing, and are told once it stands for them again.
- An open page shows a notice, and shows it no more, as that changes.
- `console plugins` and `console plugin <key>` name the notices that stand for the reader, and with which command or on which page each is seen to, the second with the key of each and what each item says.

The telling is one event of the feed, `plugin.notified`, for all who are told together, `NOTICE_TOLD_AT_ONCE` (100) at most, and as many events one after the other as a crowd takes, `NOTICE_EVENTS_A_PASS` (5) of a notice each half minute.
It says which notice and how many (`notice`, `members`), and neither whom nor with which values.
A process tells from three minutes after its start (`NOTICES_AFTER_START_MS`): while a version replaces the one before, a process of that one, which knows of no notice, would read the event and tell nobody, and nobody is told twice.
