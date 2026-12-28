---
"@skillcdn/console": patch
---

What a workspace says to whoever is not in is taken by one rule, the one its pages show it by. `PATCH /api/v1/workspace`, the settings' form and `console workspace public` refuse an address for `signInLink` or `policyLink` that has a user or a password before its host, a space, a backslash or a character a reader does not see, or that is no `https://` address with a host; and a `signInNote` or a `contact` with nothing in it a reader sees, fillers or soft hyphens alone. Before, the console kept an address its pages then did not show, and showed anyone one with a password in it.

- `outsideHref` says it, with `workspaceLineProblem` for a form, in `workspace-lines`; `hasVisibleCharacter` and `hasUnseenCharacter` are in `text`. None is exported from the package's entry points.
- A language pack has `settings.workspace.lineProblem` beside `addressProblem`.
