---
"@skillcdn/console": patch
---

The skill `deploying-a-console` says what a console that takes in people from outside its organization needs on its first day: a GitHub App that is public, since GitHub answers `404` at a private one to whoever is not of the account that owns it, or the sign-in with Google; and the line and the link its sign-in page shows to whoever is not in yet, set with `console workspace public`.

The script that registers the GitHub App, `github-app.mjs`, which `deploy/install.sh --github-app` runs too, registers a person's own app public: GitHub lets nobody but its owner sign in with a private app of a person's own, so nobody an administrator let in could sign in before.
For an organization's app it takes `--public`, and the skill asks for it wherever anyone signs in whose GitHub account is not a member of the organization, a person an administrator lists or an agent account with a GitHub account of its own.
An app registered before stays as it is until it is made public on its page at GitHub (Advanced, Make public).
