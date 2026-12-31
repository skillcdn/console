---
"@skillcdn/console": patch
---

What is broken or about to end stands at the top of the front page of whoever can mend it, until it is mended, and is told once under the bell, and once more when it is mended:

- an agent account that is not heard from, was refused, failed or does not start at the console;
- its sign-in to its product, one given to a cloud environment, and one at another console, days before it ends where that is known, and once it has ended or is good no more;
- its messenger, where its token is missing or refused or it cannot connect;
- for administrators, that nothing runs accounts at the console where one is to run there, who is in that cannot be checked, a plugin that does not work or waits for a new permission, and a workspace that is nearly full.

Each says since or until when and leads to the page it is mended on, the same words in the front page, the bell, `console notifications` and what a messenger is sent.
What goes on by itself within minutes is not said, and nobody is told of one thing twice: an account's manager is no longer told apart that its sign-in ends (`agent.sign_in_ending` is written no more), nor of a failure that was over at once.
What was broken for longer than a day as the console was updated stands on the front page, and nobody is sent a word of it.
Administrators are told of a new member, once, under a kind of its own, `joined`, on by default: `console notify --off joined`.

- `GET /api/v1/notices`, fifty at the most and how many `more`, and `POST /api/v1/notices/close` (`REST_ROUTES.notices`), and `client.notices()` and `client.closeNotice()`; `noticeWords` puts one into words and `noticePage` says where it is mended.
- `PluginNotices` takes the console's own as `own` and `onCloseOwn`, and draws both as one card with a line for each, the way to mend it quiet beside what it says; on a phone the first line stands alone until the rest is asked for. A page of a custom console that leaves them out draws the plugins' alone.
- `LinkButton` takes `variant="ghost"` and `size="sm"`.
- A plugin that carries notifications hears `console:workspace.notified` and is handed the notice whole, in every language, as `data.notice` (`PluginHookNotice`): its name, its sentence, the page and whether it stands or is over, with the `tone` `info` once it is. One that hears how the agent accounts stand (`people:read:all`) is handed `agent.state_changed` and `agent.move_changed` the same way: that an account was stopped, runs again or goes on with work that was cut, that it needs a hand before it moves, that it moved, and that its move was called off. `workspace.directory_changed` and `workspace.bound_near` are heard as before and tell nobody (`data.told` is empty). A plugin that put any of these into words of its own carries `data.notice` instead, to those `data.told` names.
