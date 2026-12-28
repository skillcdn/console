---
"@skillcdn/console": patch
---

What someone new meets says the next step.

- The sign-in page shows what an administrator wrote for whoever cannot sign in: one line and one `https` link, on the workspace's settings, under the ways in, or inside the refusal of an account that is not listed. Empty, the page is as it was. The sentence under a way in says that the people an administrator added get in too.
- `/kept`, a page read signed in or not, says what the console keeps of a person and of an agent account, who reads it, for how long and how it is removed, with a contact and a policy address of your own where you set them. The sign-in page and the person's menu lead to it.
- The front page tells a member who is in no project so, and an administrator that there is none yet. Where nobody arranged the page, the projects stand first, in rows of their own, and the plugins' widgets under them: `home:top` and `home:bottom` now order the widgets among themselves. A page somebody arranged stays as it is.
- Being put in a project is told to that member, under a notification kind of its own, `added`, on by default; for an agent account it waits for its next turn.
- A board shows a person with no agent connected the way to connect one, and the Agents page opens on the connected agents for whoever has no agent account to look at.
- `console workspace public [--sign-in-note] [--sign-in-link] [--contact] [--policy-link]` sets the four lines; `PATCH /api/v1/workspace` takes them as `signInNote`, `signInLink`, `contact` and `policyLink`, and `GET /api/v1/me` answers them to anyone.

For a console built on the package: `SignIn` takes `help` and `keptHref`, both optional; `WhatIsKept` is the new page's component; a route `{ name: "agents" }` carries `view: undefined` where the address names none, and `agentsHref("mine")` is `/agents?view=mine`; `projects.empty` of a language pack has `titleMember` and `bodyMember` beside `title` and `body`.
