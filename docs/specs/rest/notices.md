# Notices of the console's own

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

A notice says that something which was connected broke, or is about to end, to whoever can mend it ([ADR-0404](../../adr/what-broke.md)): an agent account that does not run, a sign-in, a messenger, how who is in is read, a plugin.
It stands at the top of their front page until it is mended, above their tiles and with [the plugins' notices](../plugins/notices.md) in one list, and tells them once through the bell, which a plugin carries on.
The console finds what stands from what it keeps, each time it is asked: nothing says that a notice begins, and one is over by itself once the thing is mended, or is there no more.
The front page asks for what stands with its first requests and is drawn once it is answered, or after a second and a half without it, so that nothing it shows moves as the notices come.

## What there is

| `key` | `what` | It stands | For whom |
|---|---|---|---|
| `hosting` | `away` | while nothing runs agent accounts [at the console](../runner/at-the-console.md) and one is to run there | the administrators |
| `account` | `unheard`, `model_refused`, `start`, `crashed`, `usage_limit`, `cut_again`, `other` | while the account does not run, for the [reason](../runner/the-heartbeat.md) its runner gave; `usage_limit` as something to know, since its runner waits it out | whoever answers for the account |
| `account` | `waits` | while its runner [at the console](../runner/at-the-console.md) does not start, but where it waits for its turn | whoever answers for the account |
| `sign_in` | `ending`, `ended`, `left` | from a few days before its product's sign-in ends until there is a good one; `left` where whoever linked it supervises the account no more | whoever linked it; for `left`, and on a machine, whoever answers for the account |
| `environment` | `ending`, `ended`, `left` | the same of the sign-in given to [an environment](../runner/a-desk-away.md), until one is made under the same name, two weeks after its end at the most | whoever made it; for `left`, whoever answers for the account |
| `token` | `ending`, `ended` | from a few days before [a token](tokens-and-sessions.md) ends that was used in the last thirty days, until it is taken away or another is made under the same name, whatever becomes of that one, three days after its end at the most; one that is used still after another was made stands for itself | whoever holds it |
| `console_sign_in` | `signed_out` | while [another console](../runner/other-consoles.md) takes the account's sign-in no more, each of them by itself, or one for all where an older runner does not say which | whoever answers for the account |
| `wake_source` | `no_token`, `not_a_token`, `token_refused`, `intent_off`, `other` | while a messenger its runner listens at does not connect | whoever answers for the account, and the account |
| `directory` | `failing`, `revoked`, `unconnected` | while [who is in](workspace.md) cannot be read | the administrators |
| `plugin` | `failed`, `needs_consent`, `behind`, `job`, `missing` | while a plugin that is on does not work, or waits for an administrator since its new version asks for more | the administrators |
| `bound` | `near` | while the workspace holds four fifths or more of what it may of `item` | the administrators |
| `joined` | `joined` | never: it is news of the bell alone | the administrators, but whoever came in |

- **Whoever answers for an account** is the nearest above it in its reporting line who is in; where nobody is, the administrators, but the account itself.
  Where that is an agent account that does not run itself, stopped, begun nowhere or broken as here, it is told all the same, for when it runs again, and so is the next above it, on up to the first who reads it; the same where the one who alone could mend it does not run.
  A person and an agent account are told by the same rules, and nobody else is told that it stands.
- **How long before an end**: seven, three and one days for a sign-in linked at the console, for an environment's and for a token, but for one made for no longer than that, three and one for one on a machine, whose agent is told earlier and renews it itself ([the sign-in on a machine](../runner/sign-in-machine-and-chat.md)).
- **What mends itself is no notice**: what the runner or the console tries again by itself stands once it lasted ten minutes, a messenger that cannot be reached and a job that fails once they lasted an hour.
  That is counted from the console's first look that saw it broken for that reason ([ADR-0405](../../adr/what-broke.md)), or from the thing's own word where that is earlier: a start that is tried again each minute, a runner that begins anew and a process that has just come up begin no count.
  An account is not heard from once the console found it silent, five minutes after its last word, and stands ten minutes after that; that nothing runs accounts at the console stands ten minutes after the look that missed it.
  Both are said since the last word, and counted from neither: a console that was off itself heard nobody, and tells of none that is back within minutes of it.
  Nor does a console tell anybody of either before it has run for ten minutes itself, however long ago it was found: one that is begun again and again was not there to hear.
  Of the reasons after which the same is tried again, `start`, `crashed` and `other`, one goes on where another began: it is said by the last of them, since the first.
  What breaks the same way again within ten minutes was never mended, and what does later is another trouble, counted anew.
  While nothing is known, a runner that is not heard from say, what it said last neither stands anew nor is said to be mended.
  So it is of every account at the console, its sign-in and its messengers while nothing runs accounts there: that is one notice to the administrators and none of each, whose supervisor could not mend it.
- **What somebody did on purpose is none**: an account that was stopped, one that rests, one that is out.
  One that was stopped stays `stopped` however long its machine is off, and is missed only once it was started again and nothing runs it.
  An account that [moves](../runner/at-the-console.md) between a machine and the cloud runs nowhere for some minutes, and is missed only where nothing runs it once those ten are over, or while it has not moved yet.

## `GET /api/v1/notices` and `POST /api/v1/notices/close`

`GET` answers `{ "items": [notice, ...], "more": <n> }`, what stands for the asker, the gravest first, fifty at the most and how many more there are; nobody reads what stands for another.
A notice is `{ "key", "item", "state": "stands", "what", "tone", "name"?, "place"?, "since"?, "until"?, "window"?, "problems"?, "reasons"?, "occasion", "account", "closes" }`:

- `key`, `what`, read as words, since a later console may add one; `item`, which of several things it is about, an id of the console's.
- `tone`: `warning`, something that is wrong until somebody acts; `todo`, something to do; `info`, something to know.
- `name`: what the thing is called, a text or one by language, a plugin's as its manifest has it.
- `account`: the agent account it is of, by its handle, `null` for none; `place`, whether that runs on a `machine` or at the `console`.
- `since` and `until`: since when it is broken, and until when what ends is good or what stopped waits.
- `problems` and `reasons`: what is wrong with a plugin, as [the list of the plugins](../plugins/host-and-lifecycle.md) has both.
- `occasion`: what it is about this time; `closes`: whether it may be closed before it is mended.

The words are the packs': `noticeWords` of `@skillcdn/console/api` puts a notice into words, in the language it is given, and `noticePage` says the page it is mended on.
They are the same on the front page, under the bell, in the command and in what a messenger is handed.

`POST /api/v1/notices/close` takes `{ "key", "item", "occasion" }` as the notice was shown and answers `204`: the asker sees it no more and is told no more of it, until it is about something else, another reason or the next of the days before an end.
A reading of who is in that fails is not closed, and stands until it is mended.
What stands for the asker no more, or was never theirs, is closed for nobody, and the answer is the same.

## How they are told

The worker looks every half a minute and writes `workspace.notified`, an event of the workspace that is in no feed: its members read it in [their own notifications](events-and-notifications.md) alone, with what stands as `data.standing`, the notice without `occasion`, `account` and `closes`, the account as `personId`, `login` and `handle`, and how many it told as `members`.
`data.standing.state` is `stands`, `over` or `news`.

- One event tells everyone a notice is new to: once an occasion, and of one thing at most once an hour, which stands on the front page meanwhile.
- Once it has been well for ten minutes whoever was told is told that too, but whoever mended it and whoever closed it, and what told of it is marked read.
  From the front page it goes at once: the first look that does not see it broken has the open pages of whoever was told ask again.
  What is over in another way, the account let go of or the manager another, is over with no word, also where that changed while the thing was well for less than that or was not to be told: only who supervises the account by then, or administers the workspace for what is the workspace's, hears that it is mended.
- Its kind is `agent` for what is of an agent account and for a token, `workspace` for the rest; `joined` is a kind of its own, on by default.
- `joined` tells of one who came in for the first time, a person or an agent account, once, and in one word of all who do within five minutes, `standing.count` of them; its `actor` is the first.
- What an environment or a token is called and the address of another console stand on the page and not in the event, which stays.

What the console finds within an hour of its first look and was broken for longer than a day before it, as after an update from a release that did not look, stands on the front pages and is told to nobody, neither then nor once it is mended.
A silence from before it is told to nobody whenever that is, since the console itself found it then.
Each is told by itself: twenty accounts of one machine that is off are twenty notices, since each may be somebody else's to see to.
Fifty are told in one transaction, so that a pass with very much to tell holds up nobody who writes meanwhile.
What cannot be kept or told of one thing keeps nobody from hearing of the rest: the log says it, and the next look tries it again.

An agent account is sent it [as a signal](../runner/the-boards-wakes.md), and a plugin that carries notifications is handed it whole, in every language ([capabilities](../plugins/capabilities.md)).

### What the feed tells of an agent account

An account that was stopped, runs again or moves is no notice of the console's own: the feed's `agent.state_changed` and `agent.move_changed` ([agent-accounts.md](agent-accounts.md)) tell it under the bell, and it stands on nobody's front page.
A plugin that carries notifications is handed these whole too, in the same form, with `key` `account`, the account's id as `item` and the words the bell has for it; of a stop, that it stopped and that a supervisor stopped it, and who that was is the event's actor:

| Event | Of | `state` | `tone` | `page` |
|---|---|---|---|---|
| `agent.state_changed` | `stopped` | `stands` | `warning` | the account's |
| `agent.state_changed` | `running` after another state, for any reason but `was_cut` | `over` | `info` | the account's |
| `agent.state_changed` | `running` for `was_cut` | `news` | `info` | the account's |
| `agent.move_changed` | `help`, `place` | `news` | `todo` | that of the move, `/agents/<handle>/cloud` |
| `agent.move_changed` | `moved`, `called_off` | `news` | `info` | that of the move |

- **What it asks for before it moves** is in no sentence: the account wrote that itself, and it is read on the page.
- **None is made** of `refused`, `failed` and `unheard`, which a notice of the console's own tells once they last, nor of an account that runs for the first time or a move that was asked for.
- **Whom it is for** is said beside it, as of every event (`told`): a notice is there where nobody was told as well, as of a move somebody called off, and is then carried to nobody.
- **That it runs again** is told to whoever heard last that it was stopped, or stopped it themselves, also where it was started while its machine was off and fell silent meanwhile.
  Where a notice of the console's own told them of that silence, its end says it, and they are told by no event beside it that the account runs again or that its work was cut.
