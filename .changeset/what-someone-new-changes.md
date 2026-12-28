---
"@skillcdn/console": patch
---

Breaking: what someone new meets changed four things that were there.

- `agentsHref("mine")` answers `/agents?view=mine`, where it answered `/agents`; `agentsHref()` answers `/agents`, which opens on the view the page chooses.
- A route `{ name: "agents" }` carries `view: undefined` where the address names no view, where it carried `"mine"`: a console that reads `route.view` chooses the view then.
- A language pack of your own must have `titleMember` and `bodyMember` under `projects.empty`, beside `title` and `body`.
- On a front page nobody arranged, a widget a manifest places at `home:top` stands under the projects, no longer above them: `home:top` and `home:bottom` order the widgets among themselves there. A page somebody arranged does not move, and a tile that arrives on it takes the first room in the order it always did: the widgets placed at `home:top`, the projects, then the other widgets.
