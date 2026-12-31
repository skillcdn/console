---
"@skillcdn/console": patch
---

What someone new meets says the next step.

- The sign-in page shows what an administrator wrote for whoever cannot sign in: one line and one `https` link, on the workspace's settings, under the ways in, or inside the refusal of an account that is not listed. Empty, the page is as it was. The sentence under a way in says that the people an administrator added get in too.
- `/kept`, a page read signed in or not, says what the console keeps, who reads it, for how long and how it is removed. The sign-in page and the person's menu lead to it, and read before signing in it leads on to the sign-in page by the workspace's name.
  - What most come for stands first, a line each, with a contact and a policy address of your own where you set them. Under it a thing is found by its name: of a person and of an agent account, with for how long or by whom beside it, who reads what, and what is kept of whoever writes where an agent account reads without being a member.
  - What goes, what stays and what the console cannot remove stand side by side, for a member and for someone outside.
  - Every table of the console's database and every column that keeps a fact of a member is held to a row of it by a test, and every figure on it is read from the limit the code goes by, in both languages.
- The front page tells a member who is in no project so, and an administrator that there is none yet. Where nobody arranged the page, the projects stand first, in rows of their own, and the plugins' widgets under them. A page somebody arranged stays as it is.
- Being put in a project is told to that member, under a notification kind of its own, `added`, on by default; for an agent account it waits for its next turn.
- A board shows a person with no agent connected the way to connect one, and the Agents page opens on the connected agents for whoever has no agent account to look at.
- `console workspace public [--sign-in-note] [--sign-in-link] [--contact] [--policy-link]` sets the four lines, `none` or a blank taking one away; `PATCH /api/v1/workspace` takes them as `signInNote`, `signInLink`, `contact` and `policyLink`, and `GET /api/v1/me` answers them to anyone.
- One rule says what the four lines take, asked alike by the API, the settings' form and the command, which say what is wrong at the field or the flag and print nothing they were given back.
  - A line, `signInNote` or `contact`: one line with something in it a reader sees and no character that hides. An emoji joined from several holds a character that does not show, and is not taken; a plain one is.
  - An address, `signInLink` or `policyLink`: `https://` and a host written in letters of any script, digits, hyphens and dots, with no space, no backslash, no character a reader does not see, and no user or password before the host. It tells no look-alike.

For a console built on the package: `SignIn` takes `help` and `keptHref`, both optional; `WhatIsKept` is the new page's component, and takes `signIn`, `{ href, workspace }`, optional, for the way on to the sign-in page. A pack writes the page's rows as `KeptRow`s and `KeptFate`s, given the figures (`KeptFigures`, `KEPT_FIGURES`). `outsideHref`, `publicWordsProblem` and `workspaceLineProblem` say the rule, in `workspace-lines`, and are not exported from the package's entry points. What changed in what was there is in the entry that begins `Breaking:`.
