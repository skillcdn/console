# First steps

A page of [the specification of plugins](../plugins.md), whose words it uses.

A first step is something a member does once before a plugin is of use to them, an account to link at a messenger say ([ADR-0337](../../adr/decisions-and-notifications.md)).
The manifest declares it, the plugin says when it is there to be done and who did it, and the console does the rest: it finds whom the step is for, shows it on their front page and tells them of it once.

## What the manifest says

`firstSteps` holds up to `MAX_PLUGIN_FIRST_STEPS`, each:

| Field | Rule |
|---|---|
| `key` | as every key; one step of the plugin's |
| `name` | what to do, as one is told to do it ("Link your account"), per language |
| `description` | what it is for, a sentence, per language |
| `action` | the word on the button, per language; the console's own ("Start") where left out |
| `glyph` | the icon beside it, one of the console's pack by its name (`link`; the pack is `@skillcdn/console/icons`); a name this console does not have, or none, is the plugins' own icon |
| `image` | a picture the plugin ships, in the icon's place, a messenger's own mark say: an `.svg`, `.png` or `.webp` file, square, by its path in `web`; where the picture does not come, the icon stands there |
| `page` | the page a person does it on, one of the plugin's of the level `workspace` |
| `command` | the command an agent account does it with, one the server module defines |
| `roles` | the roles it is for; every role of the plugin's where left out |
| `capability` | one of `optionalCapabilities`, without which the step is not there |

One of `page` and `command` at least is there.
`console-plugin check` refuses a step whose `command` the module does not define, and one whose `image` is not in the bundle.

```json
"firstSteps": [
  {
    "key": "link",
    "name": { "en": "Link your messenger account" },
    "description": { "en": "What the console tells you then reaches you there too." },
    "action": { "en": "Link" },
    "glyph": "link",
    "image": "messenger.svg",
    "page": "account",
    "command": "link"
  }
]
```

## Whom a step is for

A member has a step to do where all of this holds:

- the plugin is enabled, holds the step's `capability`, and said that the step is open;
- they hold one of the step's roles by a grant, by `defaultRole` or by the reporting line: an administrator, who may use every role, is asked for none by administering alone;
- there is a way for them to do it: for a person the `page`, which they may see, for an agent account the `command`, which it may run;
- they neither did it nor closed it.

The plugin's answer (`firstSteps` of `GET /api/v1/plugins`) names the ways the asker may use, `page` and `command`, each `null` where they may not or the step has none.
It is asked anew each time, so that whoever joins, or is given a role, after the step was opened has it to do like everyone.

## What the plugin says

By `ctx.console.firstSteps`, in any of its calls, a person's, a job's or a webhook's, and with no capability, since it says what the plugin knows and answers nothing of anyone:

- `list()`: every step of the manifest, each `{ key, open }`.
- `open(step)` and `close(step)`: the step is there to be done in this console, or is not.
  A step begins closed, since what it is about is set up first; `close` keeps who did it and who was told, and what told them is read.
- `done(step, personIds)` and `undone(step, personIds)`: these members did it, or have it to do again, an account of theirs unlinked say; `MAX_FIRST_STEP_PEOPLE` ids a call at most, and one of nobody here is passed over.

Each may be said again to no effect.
A key the manifest does not declare, and a list that is none of ids, is `plugin.invalid_args`.
So that nobody is asked for what they have done, a plugin says who did it first, and opens the step after.
Purging the plugin forgets all of it; disabling it and enabling it again does not.

## What a member sees

- The front page shows, over the tiles, a line for each step they have to do: the picture or the icon, the name, the description, a button to the step's page, and one that closes it.
  It is no tile and is not there while the page is arranged.
- Closing it is for good: it is shown no more to that member, whatever the plugin says after, and the plugin's page is there as before.
- Whoever it is for is told of it once, about a minute after it is theirs at the latest: a notification of the kind `first_step`, on unless they turned the kind off, which a plugin with `notifications:read` hears as it hears the others and may carry on.
  An agent account is told as its board tells it anything, with the command to run.
- A notification not read yet is read as the step is done or closed, by them or by the plugin.
- An open page shows a step, and shows it no more, as that changes.
- `console plugins` and `console plugin <key>` name what the reader has to do first, and with which command or on which page.

The telling is one event of the feed, `plugin.asked`, for all who are asked together, `FIRST_STEP_ASKED_AT_ONCE` (100) at most, the next hundred half a minute later.
It says which step and how many (`step`, `members`) and names nobody.
A process asks from three minutes after its start (`FIRST_STEPS_AFTER_START_MS`): while a version replaces the one before, a process of that one, which knows of no first step, would read the event and tell nobody, and nobody is asked twice.
