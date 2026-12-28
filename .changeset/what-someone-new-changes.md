---
"@skillcdn/console": patch
---

Breaking: what someone new meets changed three things that were there, and a language pack of your own must gain its words.

- `agentsHref("mine")` answers `/agents?view=mine`, where it answered `/agents`; `agentsHref()` answers `/agents`, which opens on the view the page chooses.
- A route `{ name: "agents" }` carries `view: undefined` where the address names no view, where it carried `"mine"`: a console that reads `route.view` chooses the view then.
- On a front page nobody arranged, a widget a manifest places at `home:top` stands under the projects, no longer above them: `home:top` and `home:bottom` order the widgets among themselves there. A page somebody arranged does not move, and a tile that arrives on it takes the first room in the order it always did: the widgets placed at `home:top`, the projects, then the other widgets.
- A language pack of your own must gain the words of these changes, below, or a page throws where it reads one. The English pack, `en`, has each. This release adds more: one entry of its notes lists them all.
  - The group `kept`, whole, for the page `/kept`: `title`, `lead`, `signIn`, `person`, `agent`, `outside`, `readers`, `time`, `removal` and `own`.
  - `signIn.kept`, the sign-in page's link to that page.
  - `board.connect.body` and `board.connect.link`, a board's way to connect an agent.
  - `notifications.kinds.added`, `notifications.settings.groups.membership` and `notifications.settings.hints.membership`, for being put in a project.
  - Under `settings.workspace`, for the four lines: `signInNote`, `signInNoteHint`, `signInLink`, `signInLinkHint`, `contact`, `contactHint`, `policyLink`, `policyLinkHint`, `lineNone`, `addressProblem`, and `lineProblem`, which holds `unseen` and `hidden`.
  - `projects.empty.titleMember`, beside `bodyMember`, for a member who is in no project.
